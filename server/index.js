// 循岗 EvidPath · 生产形态单进程服务
// 单 Express 进程同源托管 Vite 构建产物（dist/）与 /api/*。
// 端口契约：监听 process.env.PORT（平台强制注入 8000），本地回退 3001。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJobProfile } from './parsers/jobParser.js';
import { parseResumeFromJson, parseResumeFromText } from './parsers/resumeParser.js';
import { extractTextFromPdf, PdfExtractError } from './parsers/pdfExtract.js';
import { getMatch, loadFixture } from './scoring/llmClient.js';
import { ENGINE_VERSION } from './scoring/scoringConstants.js';
import {
  getPlan,
  getInterview,
  loadPlanFixture,
  loadInterviewFixture,
} from './planning/planningLlmClient.js';
import { PLAN_ENGINE_VERSION } from './planning/planningConstants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const DATA_DIR = path.resolve(__dirname, '../data');
const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.disable('x-powered-by');

// 简历解析双入口：application/json 走档案规则，application/pdf 走本地 pdfjs 提取
app.use(express.json({ limit: '2mb' }));
app.use(express.raw({ type: 'application/pdf', limit: '5mb' }));

// 只读 JSON 种子：启动时一次性加载，运行期不写不换
function readSeed(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf-8'));
}
const jobsSeed = readSeed('jobs.json');
const candidateSeed = readSeed('candidate.json');

// ---- API ----
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'evidpath',
    runtime: process.version,
    platformPort: Number(process.env.PORT) || null,
  });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ source: 'fictional_seed', count: jobsSeed.length, items: jobsSeed });
});

app.get('/api/jobs/:id', (req, res) => {
  const hit = jobsSeed.find((job) => job.id === req.params.id);
  if (!hit) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.id });
  }
  res.json({ source: 'fictional_seed', item: hit });
});

app.get('/api/jobs/:id/parsed', (req, res) => {
  const hit = jobsSeed.find((job) => job.id === req.params.id);
  if (!hit) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.id });
  }
  res.json({
    source: 'fictional_seed',
    parser: 'deterministic',
    item: parseJobProfile(hit),
  });
});

app.get('/api/candidate', (_req, res) => {
  res.json({ source: 'fictional_seed', item: candidateSeed });
});

// 简历解析：JSON 档案入口与 PDF 本地上传入口共用同一套结构化规则
app.post('/api/resume/parse', async (req, res) => {
  const contentType = req.headers['content-type'] || '';

  if (contentType.includes('application/json')) {
    const body = req.body ?? {};
    const candidate = body.candidate ?? candidateSeed;
    return res.json({
      source: 'fictional_seed',
      entry: 'json',
      item: parseResumeFromJson(candidate),
    });
  }

  if (contentType.includes('application/pdf')) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'resume_pdf_empty_body' });
    }
    try {
      const text = await extractTextFromPdf(req.body);
      return res.json({
        source: 'pdf_upload',
        entry: 'pdf',
        item: parseResumeFromText(text),
      });
    } catch (err) {
      if (err instanceof PdfExtractError) {
        return res.status(422).json({ error: err.code, message: err.message });
      }
      throw err;
    }
  }

  return res.status(415).json({
    error: 'unsupported_content_type',
    supported: ['application/json', 'application/pdf'],
  });
});

// 混合评分：规则层永远在线，LLM 层可降级；无密钥时五岗位均返回 degraded=true 的离线快照
app.post('/api/match/:jobId', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  const candidateId = req.body?.candidateId ?? candidateSeed.id;
  if (candidateId !== candidateSeed.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const parsedResume = parseResumeFromJson(candidateSeed);
    const { result, degraded, degradeReason } = await getMatch({
      job,
      candidate: candidateSeed,
      parsedJob,
      parsedResume,
    });
    return res.json({
      source: 'fictional_seed',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    // 兜底：引擎内部异常也不允许 500，回落 fixture 并标注降级
    console.error('[match] engine error:', err);
    return res.status(200).json({
      source: 'fictional_seed',
      engineVersion: ENGINE_VERSION,
      degraded: true,
      degradeReason: 'llm_unreachable',
      item: loadFixture(job.id),
    });
  }
});

// S4 定向简历方案：规则层基于 MatchResult 证据链产出四步动作，LLM 仅润色措辞，异常回落 fixture
app.post('/api/plan/:jobId', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  const candidateId = req.body?.candidateId ?? candidateSeed.id;
  if (candidateId !== candidateSeed.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const parsedResume = parseResumeFromJson(candidateSeed);
    // 方案的每条动作都必须可回溯到匹配证据，先取 MatchResult 再构建方案
    const match = await getMatch({ job, candidate: candidateSeed, parsedJob, parsedResume });
    const { result, degraded, degradeReason } = await getPlan({
      job,
      candidate: candidateSeed,
      parsedJob,
      parsedResume,
      matchResult: match.result,
    });
    return res.json({
      source: 'fictional_seed',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    console.error('[plan] engine error:', err);
    return res.status(200).json({
      source: 'fictional_seed',
      engineVersion: PLAN_ENGINE_VERSION,
      degraded: true,
      degradeReason: 'llm_unreachable',
      item: loadPlanFixture(job.id),
    });
  }
});

// S4 文字版面试题单：规则层基于 JD 与简历语料出题，明确不含语音/ASR/TTS，异常回落 fixture
app.post('/api/interview/:jobId', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  const candidateId = req.body?.candidateId ?? candidateSeed.id;
  if (candidateId !== candidateSeed.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const { result, degraded, degradeReason } = await getInterview({
      job,
      candidate: candidateSeed,
      parsedJob,
    });
    return res.json({
      source: 'fictional_seed',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    console.error('[interview] engine error:', err);
    return res.status(200).json({
      source: 'fictional_seed',
      engineVersion: PLAN_ENGINE_VERSION,
      degraded: true,
      degradeReason: 'llm_unreachable',
      item: loadInterviewFixture(job.id),
    });
  }
});

// 未知 /api/* 一律返回 404 JSON（锁定契约，不回退 HTML）
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'api_not_found' });
});

// ---- 静态产物 + SPA 回退 ----
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));

  // 非 API 的 GET 路由全部回退入口页，由前端路由接管
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  // 未构建时给出明确提示，避免静默 404
  app.get('*', (_req, res) => {
    res
      .status(503)
      .json({ error: 'dist_not_built', hint: 'run `npm run build` before `npm start`' });
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[evidpath] listening on 0.0.0.0:${PORT} (node ${process.version})`);
});
