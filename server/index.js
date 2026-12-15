// 循岗 EvidPath · 生产形态单进程服务
// 单 Express 进程同源托管 Vite 构建产物（dist/）与 /api/*。
// 端口契约：监听 process.env.PORT（平台强制注入 8000），本地回退 3001。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parseJobProfile } from './parsers/jobParser.js';
import { parseResumeFromJson, parseResumeFromText } from './parsers/resumeParser.js';
import { extractTextFromPdf, PdfExtractError } from './parsers/pdfExtract.js';
import { getMatch } from './scoring/llmClient.js';
import { ENGINE_VERSION } from './scoring/scoringConstants.js';
import { getPlan, getInterview } from './planning/planningLlmClient.js';
import { createApplicationStore, ApplicationStoreError } from './applications/store.js';
import { IllegalStatusTransitionError } from './applications/statusMachine.js';
import { createCandidateStore } from './candidate/store.js';
import {
  CandidateStoreError,
  buildCandidateFromParsed,
  isCandidateFilled,
  validateCandidate,
} from './candidate/profileRules.js';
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
import {
  RECOMMEND_ENGINE_VERSION,
  buildRecommendation,
  resolveRecommendCandidate,
} from './recommend/recommendEngine.js';
import { buildOverview } from './dashboard/dashboardEngine.js';
import { DASHBOARD_ENGINE_VERSION } from './dashboard/dashboardConstants.js';
import { createJobCatalog } from './jobs/jobCatalog.js';
import { fetchCatalogJobs } from './jobs/feishuSnapshot.js';
import { buildRuleInterview, buildRuleMatch, buildRulePlan } from './jobs/jobEngine.js';
import { buildJobStatsEnvelope, loadOfficialStats } from './jobs/catalogStats.js';
import { parseAssistantChatRequest } from './assistant/assistantRequest.js';
import { requestAssistantReply } from './assistant/assistantClient.js';
import { ASSISTANT_DEGRADE_REASONS, ASSISTANT_ERROR_MESSAGES } from './assistant/assistantConstants.js';
import { createAuthRuntime } from './auth/runtime.js';
import { createAccountRouter } from './auth/router.js';
import { createAdminRouter } from './auth/adminRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const app = express();
const PORT = Number(process.env.PORT) || 3001;
// 生产可设 HOST=127.0.0.1 只监听本机、由同机 nginx 反代；默认保持 0.0.0.0 兼容平台
const HOST = process.env.HOST?.trim() || '0.0.0.0';

app.disable('x-powered-by');

// S56 去 demo 化：运行时不再加载任何本地种子岗位/候选人。
// 岗位只来自聚合目录（真实快照），档案只来自用户真实保存内容。
const candidateStore = createCandidateStore();

// S5 投递记录：内存态，S56 起初始为空列表，不再注入演示种子
const applicationStore = createApplicationStore({
  jobs: [],
  candidateId: candidateStore.getCandidate().id,
});

// S16 岗位聚合目录：内存 TTL 缓存，只装配真实快照记录（seedJobs 恒空）；
// 出站失败显式 degraded，HTTP 恒 200。时钟在装配层注入，catalog 模块自身不引用 Date。
const jobCatalog = createJobCatalog({
  seedJobs: [],
  fetchRemote: fetchCatalogJobs,
  now: () => Date.now(),
  isoNow: () => new Date().toISOString(),
});

// S54 账号持久化：EVIDPATH_AUTH_ENABLED=1 时才动态加载 node:sqlite 并挂载账号路由；
// 未开启时本段完全跳过，旧 Node 20 部署的共享内存模式行为不变。
const auth = await createAuthRuntime({ env: process.env });
if (auth.enabled) {
  // 顺序：先同源校验（状态修改），再解析会话，最后交给账号路由处理认证/私有接口
  app.use('/api', auth.csrfGuard);
  app.use('/api', auth.attachSession);
  app.use('/api/admin', await createAdminRouter({ auth, adminIds: process.env.EVIDPATH_ADMIN_USER_IDS }));
  app.use(
    '/api',
    createAccountRouter({
      auth,
      // S56：账号路由的岗位循环入参不再是本地种子，运行时不存在 JOB-00x
      jobsSeed: [],
      jobCatalog,
      getMatch,
      parseJobProfile,
      parseResumeFromJson,
      buildOverview,
    }),
  );
  console.log('[evidpath] account mode enabled (sqlite)');
}

// 简历解析双入口：application/json 走档案规则，application/pdf 走本地 pdfjs 提取
app.use(express.json({ limit: '2mb' }));
app.use(express.raw({ type: 'application/pdf', limit: '5mb' }));

// 只读联表拼装：岗位标题/城市放进 job 嵌套对象，不改 Application 本体；
// S56 起岗位事实源是聚合目录快照，标题/城市按 jobId 从目录补齐。
// decision 角标仅对本进程内已生成过 MatchResult 的岗位出现。
function assembleApplicationView(record, catalogItems = []) {
  const job = catalogItems.find((item) => item.id === record.jobId);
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

// S15 档案校验错误统一信封 {error:{code,message}}：id 锁死 403，其余校验类一律 400
function sendCandidateError(res, err) {
  if (!(err instanceof CandidateStoreError)) throw err;
  const status = err.code === 'candidate_id_locked' ? 403 : 400;
  return res.status(status).json({ error: { code: err.code, message: err.message } });
}

// S28b GET 路由档案经请求头传输：原始 header 长度上限 8KB，超限直接拒绝防 header 膨胀
const PROFILE_HEADER_MAX_LENGTH = 8 * 1024;

/**
 * S28b 引擎无状态化：统一解析单次请求携带的浏览器档案，服务端不留存任何请求档案。
 * - GET：读 x-candidate-profile 请求头（值为 encodeURIComponent(JSON.stringify(candidate))），
 *   无头回落 candidateStore 单例；有头先做 8KB 限长，再 decode + JSON.parse + validateCandidate；
 * - POST：req.body.candidate 为完整对象时校验后使用，字段缺失回落单例；
 * - 超限、解码/解析失败、档案非法一律抛 CandidateStoreError，由路由经 sendCandidateError 回 400。
 */
function resolveCandidate(req) {
  const header = req.headers['x-candidate-profile'];
  if (header !== undefined) {
    if (typeof header !== 'string' || header.length > PROFILE_HEADER_MAX_LENGTH) {
      throw new CandidateStoreError(
        'invalid_request_body',
        '请求头 x-candidate-profile 非法或超过 8KB 上限',
      );
    }
    let parsed;
    try {
      parsed = JSON.parse(decodeURIComponent(header));
    } catch {
      throw new CandidateStoreError(
        'invalid_request_body',
        '请求头 x-candidate-profile 编码或 JSON 解析失败',
      );
    }
    return validateCandidate(parsed);
  }

  const bodyCandidate = req.body?.candidate;
  if (bodyCandidate !== undefined) {
    return validateCandidate(bodyCandidate);
  }

  // S54 账号模式：已登录用户的评分一律以服务端认证档案为事实源，
  // 未填写姓名时明确要求先完成档案，绝不回落到任何内置候选人。
  if (auth.enabled && req.auth?.user) {
    const stored = auth.stores.users.readProfile(req.auth.user.id).candidate;
    if (isCandidateFilled(stored)) {
      return validateCandidate(stored);
    }
    throw new CandidateStoreError(
      'profile_required',
      '请先在「简历解析」中保存求职档案，再生成评分',
    );
  }

  // S56 本机模式：只有用户真实保存过的档案才可评分；空档案返回机器可读的 profile_required，
  // 绝不返回任何假分数，也不回落到内置候选人。
  const local = candidateStore.getCandidate();
  if (isCandidateFilled(local)) {
    return local;
  }
  throw new CandidateStoreError(
    'profile_required',
    '请先填写并保存求职档案，再生成评分',
  );
}

// ---- S56 真实岗位引擎装配 ----
// 有离线 fixture 的岗位（本地单测/fixture 场景）走既有混合引擎；真实招聘岗没有 fixture，
// 由确定性规则层产出 MatchResult/方案/题单，全程零 LLM、零伪造证据。
async function runMatchForJob(input) {
  try {
    return await getMatch(input);
  } catch {
    return buildRuleMatch(input);
  }
}

async function runPlanForJob(input) {
  try {
    return await getPlan(input);
  } catch {
    return buildRulePlan(input);
  }
}

async function runInterviewForJob(input) {
  try {
    return await getInterview(input);
  } catch {
    return buildRuleInterview(input);
  }
}

// 集群编排器引擎可注入：真实岗位的匹配/方案/题单同样收敛到规则层，阶段不会整段 failed
const clusterEngines = {
  parseJobProfile,
  parseResumeFromJson,
  getMatch: runMatchForJob,
  getPlan: runPlanForJob,
  getInterview: runInterviewForJob,
};

// ---- API ----
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'evidpath',
    runtime: process.version,
    platformPort: Number(process.env.PORT) || null,
    // S54：只暴露开关与存储类型，绝不返回数据目录、密码或 session
    authEnabled: auth.enabled,
    storageType: auth.storageType,
  });
});

// 真实校招目录在前、样例在后；刷新故障由 catalog 降级。
let compressedSnapshot;
app.get('/api/jobs', async (req, res) => {
  const catalog = await jobCatalog.getCatalog();
  res.vary('Accept-Encoding');
  if (catalog.catalogMode === 'feishu_snapshot' && req.acceptsEncodings('gzip')) {
    const key = `${catalog.snapshotAt}|${catalog.count}|${catalog.degradeReason}`;
    if (compressedSnapshot?.key !== key) {
      compressedSnapshot = { key, body: gzipSync(JSON.stringify(catalog)) };
    }
    return res.type('json').set('Content-Encoding', 'gzip').send(compressedSnapshot.body);
  }
  res.json(catalog);
});

// S56 岗位统计口径：官方数（data/catalog-stats.json）与当前快照实测数分列返回。
// 必须注册在 /api/jobs/:id 之前，否则会被当成 id 为 stats 的岗位。
app.get('/api/jobs/stats', async (_req, res) => {
  const [catalog, official] = await Promise.all([jobCatalog.getCatalog(), loadOfficialStats()]);
  res.json(
    buildJobStatsEnvelope({
      items: catalog.items,
      snapshotAt: catalog.snapshotAt,
      sourceLabel: catalog.sources?.[0]?.label,
      official: official.official,
      degraded: catalog.degraded || official.degraded,
    }),
  );
});

app.get('/api/jobs/:id', async (req, res) => {
  const hit = await jobCatalog.findJob(req.params.id);
  if (!hit) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.id });
  }
  const source = hit.origin?.kind === 'remote' ? 'aijob_remote' : 'catalog_local';
  res.json({ source, item: hit });
});

app.get('/api/jobs/:id/parsed', async (req, res) => {
  const hit = await jobCatalog.findJob(req.params.id);
  if (!hit) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.id });
  }
  const source = hit.origin?.kind === 'remote' ? 'aijob_remote' : 'catalog_local';
  res.json({
    source,
    parser: 'deterministic',
    item: parseJobProfile(hit),
  });
});

// S15 我的档案：内存 store 为唯一事实源，信封加 edited 字段、source 改为 memory_store（item 形状不变）
app.get('/api/candidate', (_req, res) => {
  const item = candidateStore.getCandidate();
  return res.json({
    source: 'memory_store',
    edited: candidateStore.isEdited(),
    item,
  });
});

// 保存人工校正：部分或全量字段均可，校验失败走 {error:{code,message}} 信封，成功返回同 GET 信封
app.put('/api/candidate', (req, res) => {
  try {
    const result = candidateStore.updateCandidate(req.body ?? {});
    return res.json({ source: 'memory_store', edited: result.edited, item: result.item });
  } catch (err) {
    return sendCandidateError(res, err);
  }
});

// 解析结果 → Candidate 草稿：只映射不落库，parsed 结构缺失/类型错误返回 400
app.post('/api/candidate/draft', (req, res) => {
  try {
    const resumeText = req.body?.resumeText;
    if (resumeText !== undefined && (typeof resumeText !== 'string' || !resumeText.trim() || resumeText.length > 100_000)) {
      throw new CandidateStoreError('invalid_request_body', '简历正文为空或超过可保存长度');
    }
    const parsed = resumeText === undefined ? req.body?.parsed : parseResumeFromText(resumeText);
    // S56：草稿 id/source 以本机空档案为基准，不再依赖任何内置候选人
    const item = buildCandidateFromParsed(candidateStore.getCandidate(), parsed);
    return res.json({ source: 'memory_store', item });
  } catch (err) {
    return sendCandidateError(res, err);
  }
});

// 仅重置候选人档案回种子，不影响 applications
app.post('/api/candidate/reset', (_req, res) => {
  const result = candidateStore.reset();
  return res.json({ reset: result.reset, edited: result.edited, item: candidateStore.getCandidate() });
});

// 简历解析：JSON 档案入口与 PDF 本地上传入口共用同一套结构化规则
app.post('/api/resume/parse', async (req, res) => {
  const contentType = req.headers['content-type'] || '';

  if (contentType.includes('application/json')) {
    const body = req.body ?? {};
    // S56：未携带档案时用本机空档案结构解析，不再回落到内置候选人
    const candidate = body.candidate ?? candidateStore.getCandidate();
    return res.json({
      source: 'local_profile',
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

// ---- S55 简历岗位推荐：对当前真实目录全量规则打分排序，零 LLM 调用、不落库 ----
// 入参为编辑稿正文（与导出/保存求职档案同一份文本）；学历未识别时用请求体显式选择的学历补齐
// 全量参与排序，只回传前 N 条：目录为万级真实记录，整表回传会让响应体膨胀到十几 MB
const RECOMMEND_ITEM_LIMIT = 20;
app.post('/api/resume/recommend', async (req, res) => {
  const resumeText = req.body?.resumeText;
  if (typeof resumeText !== 'string' || !resumeText.trim() || resumeText.length > 100_000) {
    return res.status(400).json({
      error: { code: 'invalid_request_body', message: '简历正文为空或超过可保存长度' },
    });
  }
  try {
    const parsed = parseResumeFromText(resumeText);
    const catalog = await jobCatalog.getCatalog();
    const candidate = resolveRecommendCandidate({
      seed: candidateStore.getCandidate(),
      parsed,
      education: req.body?.education,
    });
    const recommendation = buildRecommendation({
      candidate,
      parsedResume: parsed,
      resumeText,
      jobs: catalog.items,
    });
    // 目录为 12,350 条真实记录：全量参与排序，只回传排序靠前的一页，避免响应体过大
    const item = { ...recommendation, items: recommendation.items.slice(0, RECOMMEND_ITEM_LIMIT) };
    return res.json({
      source: 'real_catalog',
      engineVersion: RECOMMEND_ENGINE_VERSION,
      item,
    });
  } catch (err) {
    if (err instanceof CandidateStoreError) {
      const status = err.code === 'candidate_id_locked' ? 403 : 400;
      return res.status(status).json({ error: { code: err.code, message: err.message } });
    }
    console.error('[recommend] engine error:', err);
    return res.status(500).json({
      error: { code: 'recommend_engine_error', message: '岗位推荐引擎执行失败' },
    });
  }
});

// 混合评分：规则层永远在线，LLM 层可降级；真实招聘岗没有离线 fixture，走确定性规则层
app.post('/api/match/:jobId', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  const candidateId = req.body?.candidateId ?? candidate.id;
  if (candidateId !== candidate.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const parsedResume = parseResumeFromJson(candidate);
    const { result, degraded, degradeReason } = await runMatchForJob({
      job,
      candidate,
      parsedJob,
      parsedResume,
    });
    // S5 增量挂载：登记本进程已生成过匹配（仅内存），供看板 decision 角标判断，响应契约不变
    markMatchGenerated(job.id, result.decision);
    return res.json({
      source: 'real_catalog',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    // 兜底：引擎内部异常也不允许回落任何虚构快照，改用规则层并标降级
    console.error('[match] engine error:', err);
    const fallback = buildRuleMatch({
      job,
      candidate,
      parsedJob: parseJobProfile(job),
      parsedResume: parseResumeFromJson(candidate),
    });
    markMatchGenerated(job.id, fallback.result.decision);
    return res.status(200).json({
      source: 'real_catalog',
      engineVersion: ENGINE_VERSION,
      degraded: true,
      degradeReason: fallback.degradeReason,
      item: fallback.result,
    });
  }
});

// S4 定向简历方案：规则层基于 MatchResult 证据链产出四步动作，LLM 仅润色措辞
app.post('/api/plan/:jobId', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  const candidateId = req.body?.candidateId ?? candidate.id;
  if (candidateId !== candidate.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const parsedResume = parseResumeFromJson(candidate);
    // 方案的每条动作都必须可回溯到匹配证据，先取 MatchResult 再构建方案
    const match = await runMatchForJob({ job, candidate, parsedJob, parsedResume });
    const { result, degraded, degradeReason } = await runPlanForJob({
      job,
      candidate,
      parsedJob,
      parsedResume,
      matchResult: match.result,
    });
    return res.json({
      source: 'real_catalog',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    console.error('[plan] engine error:', err);
    return res.status(500).json({
      error: { code: 'plan_engine_error', message: '定向方案引擎执行失败' },
    });
  }
});

// S4 文字版面试题单：规则层基于 JD 与简历语料出题，明确不含语音/ASR/TTS
app.post('/api/interview/:jobId', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }

  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  const candidateId = req.body?.candidateId ?? candidate.id;
  if (candidateId !== candidate.id) {
    return res.status(404).json({ error: 'candidate_not_found', id: candidateId });
  }

  try {
    const parsedJob = parseJobProfile(job);
    const { result, degraded, degradeReason } = await runInterviewForJob({
      job,
      candidate,
      parsedJob,
    });
    return res.json({
      source: 'real_catalog',
      engineVersion: result.engineVersion,
      degraded,
      degradeReason,
      item: result,
    });
  } catch (err) {
    console.error('[interview] engine error:', err);
    return res.status(500).json({
      error: { code: 'interview_engine_error', message: '面试题单引擎执行失败' },
    });
  }
});

// ---- S5 投递看板：内存态 CRUD + 状态机；S56 起初始为空，不再有演示种子与一键重置 ----
app.get('/api/applications', async (_req, res) => {
  const catalog = await jobCatalog.getCatalog();
  const items = applicationStore
    .listApplications()
    .map((record) => assembleApplicationView(record, catalog.items));
  res.json({ source: 'memory_store', count: items.length, items });
});

app.post('/api/applications', async (req, res) => {
  try {
    const body = req.body ?? {};
    if (typeof body.jobId !== 'string' || body.jobId.length === 0) {
      throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 jobId');
    }
    // 岗位事实源是聚合目录：真实岗位不在任何本地种子列表里
    const job = await jobCatalog.findJob(body.jobId);
    if (!job) {
      throw new ApplicationStoreError('unknown_job', `未知岗位 jobId：${body.jobId}`);
    }
    const record = applicationStore.createApplication({
      jobId: body.jobId,
      note: body.note,
      job,
    });
    return res
      .status(201)
      .json({ source: 'memory_store', item: assembleApplicationView(record, [job]) });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

app.patch('/api/applications/:id', async (req, res) => {
  try {
    const body = req.body ?? {};
    const record = applicationStore.patchApplication(req.params.id, {
      status: body.status,
      note: body.note,
    });
    const catalog = await jobCatalog.getCatalog();
    return res.json({
      source: 'memory_store',
      item: assembleApplicationView(record, catalog.items),
    });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

app.delete('/api/applications/:id', async (req, res) => {
  try {
    const removed = applicationStore.removeApplication(req.params.id);
    const catalog = await jobCatalog.getCatalog();
    return res.json({
      source: 'memory_store',
      item: assembleApplicationView(removed, catalog.items),
    });
  } catch (err) {
    return sendApplicationError(res, err);
  }
});

// ---- S8 多岗位横向对比决策台：对 getMatch 产物做纯规则聚合，不新增 LLM 调用 ----
function sendCompareSelectionError(res, validation) {
  const status = validation.code === 'job_not_found' ? 404 : 400;
  return res.status(status).json({ error: { code: validation.code, message: validation.message } });
}

// 真实岗位统一走规则层引擎：对比引擎按注入的 engines 逐岗取 MatchResult
const compareEngines = { parseJobProfile, getMatch: runMatchForJob };

app.post('/api/compare', async (req, res) => {
  const catalog = await jobCatalog.getCatalog();
  const validation = validateSelection(req.body?.jobIds, catalog.items);
  if (!validation.ok) {
    return sendCompareSelectionError(res, validation);
  }
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  try {
    const parsedResume = parseResumeFromJson(candidate);
    const comparison = await buildComparison({
      jobIds: validation.jobIds,
      jobs: catalog.items,
      candidate,
      parsedResume,
      deduped: validation.deduped,
      engines: compareEngines,
    });
    return res.json({
      source: 'real_catalog',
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
  const catalog = await jobCatalog.getCatalog();
  const validation = validateSelection(req.body?.jobIds, catalog.items);
  if (!validation.ok) {
    return sendCompareSelectionError(res, validation);
  }
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  try {
    const parsedResume = parseResumeFromJson(candidate);
    const comparison = await buildComparison({
      jobIds: validation.jobIds,
      jobs: catalog.items,
      candidate,
      parsedResume,
      deduped: validation.deduped,
      engines: compareEngines,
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
app.get('/api/cluster/:jobId/blueprint', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  res.json({
    source: 'real_catalog',
    engineVersion: CLUSTER_ENGINE_VERSION,
    item: getBlueprint(),
  });
});

// 跑单阶段：无状态、幂等；引擎异常由编排器收敛为 item.status='failed'，路由仍返回 200
app.post('/api/cluster/:jobId/stages/:stageKey/run', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  try {
    const stage = await runStage({
      job,
      candidate,
      stageKey: req.params.stageKey,
      engines: clusterEngines,
    });
    return res.json({
      source: 'real_catalog',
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
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  const pack = await buildBattlePack({
    jobId: job.id,
    jobs: [job],
    candidate,
    engines: clusterEngines,
  });
  res.json({
    source: 'real_catalog',
    engineVersion: CLUSTER_ENGINE_VERSION,
    degraded: pack.overallDegraded,
    item: pack,
  });
});

// 备战包 Markdown 下载：纯字符串模板渲染，附件文件名带 jobId
app.get('/api/cluster/:jobId/battle-pack.md', async (req, res) => {
  const job = await jobCatalog.findJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.jobId });
  }
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    return sendCandidateError(res, err);
  }
  const pack = await buildBattlePack({
    jobId: job.id,
    jobs: [job],
    candidate,
    engines: clusterEngines,
  });
  const markdown = renderBattlePackMarkdown(pack);
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="battle-pack-${job.id}.md"`);
  res.send(markdown);
});

// ---- S9 求职全景仪表盘：只读聚合 applications store 与 MatchResult 产物，不做任何写操作 ----
app.get('/api/dashboard/overview', async (req, res) => {
  let candidate;
  try {
    candidate = resolveCandidate(req);
  } catch (err) {
    // S56：仪表盘是首页唯一的只读聚合入口，档案为空时降级为空态而不是 400，
    // 否则新用户第一次进首页就看到报错；profile_required 门禁只保留给匹配/方案/集群/对比。
    if (err instanceof CandidateStoreError && err.code === 'profile_required') {
      candidate = null;
    } else {
      return sendCandidateError(res, err);
    }
  }
  const applications = applicationStore.listApplications();
  // S56：仪表盘的岗位集合只来自「用户真实投递过的岗位」，不再遍历本地种子列表
  const catalog = await jobCatalog.getCatalog();
  const jobs = [];
  const seen = new Set();
  for (const record of applications) {
    if (seen.has(record.jobId)) continue;
    seen.add(record.jobId);
    const job = catalog.items.find((item) => item.id === record.jobId);
    if (job) jobs.push(job);
  }
  /** @type {Record<string, object>} 路由层预取 MatchResult 后注入引擎，引擎自身不发请求 */
  const matchResults = {};
  const degradedJobIds = [];
  const degradeReasons = new Set();
  const parsedResume = candidate ? parseResumeFromJson(candidate) : null;

  for (const job of jobs) {
    if (!candidate) break;
    try {
      const parsedJob = parseJobProfile(job);
      const match = await runMatchForJob({ job, candidate, parsedJob, parsedResume });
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

  const overview = buildOverview({ applications, jobs, matchResults, degradedJobIds });
  return res.json({
    source: 'real_catalog',
    engineVersion: DASHBOARD_ENGINE_VERSION,
    degraded: overview.overallDegraded,
    degradeReason: [...degradeReasons][0] ?? null,
    item: overview,
  });
});

// ---- S42 循岗助手模型问答：Key 只从请求体进入，仅用于本次出站请求 ----
// 纪律：不落盘、不打印、不回显；未配置时 configured=false 由前端回落既有意图路由；
// 超时/失败一律降级为 200 信封 + degradeReason，绝不向上抛 500。
app.post('/api/assistant/chat', async (req, res) => {
  const parsed = parseAssistantChatRequest(req.body ?? {});
  if (!parsed.ok) {
    return res.status(400).json({ error: { code: parsed.code, message: parsed.message } });
  }
  if (!parsed.configured) {
    return res.json({
      configured: false,
      degraded: true,
      degradeReason: ASSISTANT_DEGRADE_REASONS.notConfigured,
      item: null,
      message: ASSISTANT_ERROR_MESSAGES.notConfigured,
    });
  }

  let outcome;
  try {
    outcome = await requestAssistantReply({
      baseUrl: parsed.baseUrl,
      apiKey: parsed.apiKey,
      model: parsed.model,
      question: parsed.question,
    });
  } catch {
    // 兜底：客户端层已收敛全部异常，这里只保证不把任何异常升级为 500
    outcome = {
      ok: false,
      code: ASSISTANT_DEGRADE_REASONS.networkError,
      message: ASSISTANT_ERROR_MESSAGES.networkError,
    };
  }

  if (!outcome.ok) {
    // 只记降级原因码，不记录请求体、凭据与出站地址
    console.warn('[assistant] model reply degraded:', outcome.code);
    return res.json({
      configured: true,
      degraded: true,
      degradeReason: outcome.code,
      item: null,
      message: outcome.message,
    });
  }

  return res.json({
    configured: true,
    degraded: false,
    degradeReason: null,
    item: outcome.item,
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

app.listen(PORT, HOST, () => {
  console.log(`[evidpath] listening on ${HOST}:${PORT} (node ${process.version})`);
});
