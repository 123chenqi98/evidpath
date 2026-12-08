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
import { createApplicationStore, loadSeedRecords } from './applications/store.js';
import { IllegalStatusTransitionError } from './applications/statusMachine.js';
import { markMatchGenerated, getGeneratedDecision } from './applications/matchRegistry.js';
import {
  buildBattlePack,
  ClusterStageError,
  getBlueprint,
  renderBattlePackMarkdown,
  runStage,
} from './orchestrator/orchestrator.js';
import { CLUSTER_ENGINE_VERSION } from './orchestrator/clusterConstants.js';
import { buildComparison, validateSelection } from './compare/compareEngine.js';
import { renderComparisonCsv } from './compare/compareCsv.js';
import { COMPARE_ENGINE_VERSION } from './compare/compareConstants.js';
import { buildOverview } from './dashboard/dashboardEngine.js';
import { DASHBOARD_ENGINE_VERSION } from './dashboard/dashboardConstants.js';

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

// S5 投递记录：服务端内存态，进程重启即回种子态，无任何持久化中间件
const applicationStore = createApplicationStore({
  jobs: jobsSeed,
  candidateId: candidateSeed.id,
  seedRecords: loadSeedRecords(),
});

// 只读联表拼装：岗位标题/城市放进 job 嵌套对象，不改 Application 本体；
// decision 角标仅对本进程内已生成过 MatchResult 的岗位出现
function assembleApplicationView(record) {
  const job = jobsSeed.find((item) => item.id === record.jobId);
  const jobRef = {
    jobId: record.jobId,
    title: job ? job.title : null,
    city: job ? job.city : null,
  };
  const decision = getGeneratedDecision(record.jobId);
  if (decision !== undefined) {
    jobRef.decision = decision;
  }
  return { ...record, job: jobRef };
}

// 新接口统一错误信封 {error:{code,message}}，状态码按 code 映射
function sendApplicationError(res, err) {
  if (err instanceof IllegalStatusTransitionError) {
    return res.status(409).json({ error: { code: err.code, message: err.message } });
  }
  const statusByCode = {
    duplicate_active_application: 409,
    unknown_job: 400,
    unknown_status: 400,
    invalid_request_body: 400,
    application_not_found: 404,
  };
  const status = statusByCode[err?.code];
  if (!status) throw err;
  return res.status(status).json({ error: { code: err.code, message: err.message } });
}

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
    // S5 增量挂载：登记本进程已生成过匹配（仅内存），供看板 decision 角标判断，响应契约不变
    markMatchGenerated(job.id, result.decision);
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
    const fallback = loadFixture(job.id);
    markMatchGenerated(job.id, fallback.decision);
    return res.status(200).json({
      source: 'fictional_seed',
      engineVersion: ENGINE_VERSION,
      degraded: true,
      degradeReason: 'llm_unreachable',
      item: fallback,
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

// ---- S5 投递看板：内存态 CRUD + 状态机 + 演示重置 ----
app.get('/api/applications', (_req, res) => {
  const items = applicationStore.listApplications().map(assembleApplicationView);
  res.json({ source: 'fictional_seed', count: items.length, items });
});

app.post('/api/applications', (req, res) => {
  try {
    const body = req.body ?? {};
    const record = applicationStore.createApplication({ jobId: body.jobId, note: body.note });
    return res.status(201).json({ source: 'fictional_seed', item: assembleApplicationView(record) });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

app.patch('/api/applications/:id', (req, res) => {
  try {
    const body = req.body ?? {};
    const record = applicationStore.patchApplication(req.params.id, {
      status: body.status,
      note: body.note,
    });
    return res.json({ source: 'fictional_seed', item: assembleApplicationView(record) });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

app.delete('/api/applications/:id', (req, res) => {
  try {
    const removed = applicationStore.removeApplication(req.params.id);
    return res.json({ source: 'fictional_seed', item: assembleApplicationView(removed) });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

// 一键重置：无条件恢复 seed 种子态，幂等，连调两次 deep equal
app.post('/api/demo/reset', (_req, res) => {
  const result = applicationStore.reset();
  res.json(result);
});

// ---- S8 多岗位横向对比决策台：对 getMatch 产物做纯规则聚合，不新增 LLM 调用 ----
function sendCompareSelectionError(res, validation) {
  const status = validation.code === 'job_not_found' ? 404 : 400;
  return res.status(status).json({ error: { code: validation.code, message: validation.message } });
}

app.post('/api/compare', async (req, res) => {
  const validation = validateSelection(req.body?.jobIds, jobsSeed);
  if (!validation.ok) {
    return sendCompareSelectionError(res, validation);
  }
  try {
    const parsedResume = parseResumeFromJson(candidateSeed);
    const comparison = await buildComparison({
      jobIds: validation.jobIds,
      jobs: jobsSeed,
      candidate: candidateSeed,
      parsedResume,
      deduped: validation.deduped,
    });
    return res.json({
      source: 'fictional_seed',
      engineVersion: COMPARE_ENGINE_VERSION,
      degraded: comparison.overallDegraded,
      degradeReason: comparison.degradeReasons[0] ?? null,
      item: comparison,
    });
  } catch (err) {
    // buildComparison 内部已逐岗收敛，此处仅作兜底，不把异常抛成裸 500
    console.error('[compare] engine error:', err);
    return res.status(500).json({
      error: { code: 'compare_engine_error', message: '横向对比引擎执行失败' },
    });
  }
});

app.post('/api/compare/csv', async (req, res) => {
  const validation = validateSelection(req.body?.jobIds, jobsSeed);
  if (!validation.ok) {
    return sendCompareSelectionError(res, validation);
  }
  try {
    const parsedResume = parseResumeFromJson(candidateSeed);
    const comparison = await buildComparison({
      jobIds: validation.jobIds,
      jobs: jobsSeed,
      candidate: candidateSeed,
      parsedResume,
      deduped: validation.deduped,
    });
    const csv = renderComparisonCsv(comparison);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="job-comparison.csv"');
    return res.send(csv);
  } catch (err) {
    console.error('[compare csv] engine error:', err);
    return res.status(500).json({
      error: { code: 'compare_engine_error', message: '横向对比 CSV 渲染失败' },
    });
  }
});

// ---- S7 求职决策 Agent 集群：无状态编排，阶段逐个门禁推进，后端不持有集群进度 ----
app.get('/api/cluster/:jobId/blueprint', (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  res.json({
    source: 'fictional_seed',
    engineVersion: CLUSTER_ENGINE_VERSION,
    item: getBlueprint(),
  });
});

// 跑单阶段：无状态、幂等；引擎异常由编排器收敛为 item.status='failed'，路由仍返回 200
app.post('/api/cluster/:jobId/stages/:stageKey/run', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  try {
    const stage = await runStage({
      job,
      candidate: candidateSeed,
      stageKey: req.params.stageKey,
    });
    return res.json({
      source: 'fictional_seed',
      engineVersion: CLUSTER_ENGINE_VERSION,
      degraded: stage.degraded,
      degradeReason: stage.degradeReason,
      item: stage,
    });
  } catch (err) {
    if (err instanceof ClusterStageError && err.code === 'unknown_cluster_stage') {
      return res.status(400).json({ error: { code: err.code, message: err.message } });
    }
    throw err;
  }
});

// 聚合备战包 JSON：五阶段顺序聚合，失败阶段保留 failed 状态，不阻断其余产物
app.get('/api/cluster/:jobId/battle-pack', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  const pack = await buildBattlePack({ jobId: job.id, jobs: jobsSeed, candidate: candidateSeed });
  res.json({
    source: 'fictional_seed',
    engineVersion: CLUSTER_ENGINE_VERSION,
    degraded: pack.overallDegraded,
    item: pack,
  });
});

// 备战包 Markdown 下载：纯字符串模板渲染，附件文件名带 jobId
app.get('/api/cluster/:jobId/battle-pack.md', async (req, res) => {
  const job = jobsSeed.find((item) => item.id === req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  const pack = await buildBattlePack({ jobId: job.id, jobs: jobsSeed, candidate: candidateSeed });
  const markdown = renderBattlePackMarkdown(pack);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="battle-pack-${job.id}.md"`);
  res.send(markdown);
});

// ---- S9 求职全景仪表盘：只读聚合 applications store 与 getMatch 产物，不新增 LLM 调用、不做任何写操作 ----
app.get('/api/dashboard/overview', async (_req, res) => {
  const applications = applicationStore.listApplications();
  /** @type {Record<string, object>} 路由层预取 MatchResult 后注入引擎，引擎自身不发请求 */
  const matchResults = {};
  const degradedJobIds = [];
  const degradeReasons = new Set();
  const parsedResume = parseResumeFromJson(candidateSeed);

  for (const job of jobsSeed) {
    try {
      const parsedJob = parseJobProfile(job);
      const match = await getMatch({ job, candidate: candidateSeed, parsedJob, parsedResume });
      matchResults[job.id] = match.result;
      if (match.degraded) {
        degradedJobIds.push(job.id);
        if (match.degradeReason) degradeReasons.add(match.degradeReason);
      }
    } catch (err) {
      // 单岗异常收敛为缺失占位：不写入 matchResults，引擎对该岗走空态，整体不 500
      console.error('[dashboard] match failed:', job.id, err);
      degradedJobIds.push(job.id);
      degradeReasons.add('dashboard_match_failed');
    }
  }

  const overview = buildOverview({ applications, jobs: jobsSeed, matchResults, degradedJobIds });
  return res.json({
    source: 'fictional_seed',
    engineVersion: DASHBOARD_ENGINE_VERSION,
    degraded: overview.overallDegraded,
    degradeReason: [...degradeReasons][0] ?? null,
    item: overview,
  });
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
