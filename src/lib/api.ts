// S2 解析层接口封装：只对接本机同源 /api，无任何外部服务
import { browserProfileStore } from '@/features/profile/profileStore';
import { notifyAuthRequired } from '@/features/auth/sessionNotice';
import type {
  ApplicationMutationResponse,
  ApplicationStatus,
  ApplicationsListResponse,
  BattlePackResponse,
  Candidate,
  CandidateDraftResponse,
  CandidateProfileResponse,
  CandidateResetResponse,
  ClusterBlueprintResponse,
  ClusterStageResponse,
  ComparisonResponse,
  DashboardOverviewResponse,
  InterviewResponse,
  JobCatalogResponse,
  JobStatsResponse,
  MatchResponse,
  ParsedJobProfile,
  ParsedResume,
  PlanResponse,
  RecommendRequest,
  RecommendResponse,
  SaveCandidateRequest,
} from '@/types';

async function readError(res: Response): Promise<never> {
  let message = `请求失败（${res.status}）`;
  try {
    const body = await res.json();
    if (body?.message) message = body.message;
    else if (body?.error) message = body.error;
  } catch {
    // 非 JSON 错误体时保留默认文案
  }
  throw new Error(message);
}

// ---- S28b 引擎无状态化：浏览器本地档案随单次请求注入，服务端不留存 ----

/**
 * 读取当前浏览器档案。
 * 请求可能在直接打开集群等页面时先于档案编辑器发出，在这里按需初始化档案库。
 * 浏览器存储不可用时返回 null，由服务端按 profile_required 明确要求先保存档案。
 */
function readProfileForRequest(): Candidate | null {
  try {
    const profile = browserProfileStore.init(() => new Date().toISOString()).getProfile();
    // 空白档案（姓名为空）不作为请求档案发送：服务端会明确要求先完成求职档案，
    // 避免把空档案当作可评分档案。
    return profile && profile.name.trim().length > 0 ? profile : null;
  } catch {
    return null;
  }
}

/** POST 请求体合并：档案存在时挂 candidate，不存在时原样返回，旧调用默认行为不变 */
function withProfileBody(body: Record<string, unknown>): Record<string, unknown> {
  const candidate = readProfileForRequest();
  return candidate ? { ...body, candidate } : body;
}

/** GET 请求头注入：档案存在时返回带 x-candidate-profile 的 headers，否则返回空对象 */
function profileHeaderInit(): HeadersInit {
  const candidate = readProfileForRequest();
  if (!candidate) return {};
  return { 'x-candidate-profile': encodeURIComponent(JSON.stringify(candidate)) };
}

/** JD 确定性解析结果 */
export async function fetchParsedJob(jobId: string): Promise<ParsedJobProfile> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/parsed`);
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedJobProfile;
}

/** 简历 JSON 入口：使用请求体携带的档案，未携带时由服务端用空档案结构解析 */
export async function parseResumeFromSeed(): Promise<ParsedResume> {
  const res = await fetch('/api/resume/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'seed' }),
  });
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedResume;
}

/** 简历 PDF 入口：本地 pdfjs 提取，失败时后端返回明确错误码 */
export async function parseResumeFromPdf(file: File): Promise<ParsedResume> {
  const res = await fetch('/api/resume/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedResume;
}

/** S3 混合评分：规则层永远在线，LLM 不可用时后端自动回落离线快照 */
export async function fetchMatch(jobId: string, candidateId?: string): Promise<MatchResponse> {
  const res = await fetch(`/api/match/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withProfileBody(candidateId ? { candidateId } : {})),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as MatchResponse;
}

/** S4 四步定向简历方案：证据链回溯 MatchResult，LLM 仅润色措辞，失败回落离线快照 */
export async function fetchPlan(jobId: string, candidateId?: string): Promise<PlanResponse> {
  const res = await fetch(`/api/plan/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withProfileBody(candidateId ? { candidateId } : {})),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as PlanResponse;
}

/** S4 文字版面试题单：仅文字题与应答要点，不含语音/ASR/TTS，失败回落离线快照 */
export async function fetchInterview(jobId: string, candidateId?: string): Promise<InterviewResponse> {
  const res = await fetch(`/api/interview/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withProfileBody(candidateId ? { candidateId } : {})),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as InterviewResponse;
}

/** S5 带错误码的异常：供界面区分 409 重复投递 / 非法流转等口径 */
export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** 解析 {error:{code,message}} 信封，兼容旧接口的扁平 error 字段；账号接口复用同一错误口径 */
export async function readEnvelopeError(res: Response): Promise<never> {
  let message = `请求失败（${res.status}）`;
  let code = `http_${res.status}`;
  try {
    const body = await res.json();
    if (body?.error?.code) code = body.error.code;
    if (body?.error?.message) message = body.error.message;
    else if (body?.message) message = body.message;
    else if (typeof body?.error === 'string') message = body.error;
  } catch {
    // 非 JSON 错误体保留默认文案与状态码
  }
  // S62 会话失效：私有接口 401 广播给 authStore，页面据 needsLogin 改渲染登录引导而不是 401 错误块
  if (res.status === 401 && code === 'auth_required') {
    notifyAuthRequired();
  }
  throw new ApiError(code, message);
}

/**
 * S16 聚合岗位目录：真实招聘快照记录，含 degraded/sources 等目录元数据。
 * 路径与函数名不变，循岗助手仅消费 items，零改动兼容。
 */
export async function fetchJobs(): Promise<JobCatalogResponse> {
  const res = await fetch('/api/jobs');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as JobCatalogResponse;
}

/** S56 岗位统计：官方口径（公司/岗位）与当前快照实测口径分列，页面必须区分展示 */
export async function fetchJobStats(): Promise<JobStatsResponse> {
  const res = await fetch('/api/jobs/stats');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as JobStatsResponse;
}

/** S5 投递看板：全量记录（服务端按 updatedAt 倒序，含 job 联表对象） */
export async function fetchApplications(): Promise<ApplicationsListResponse> {
  const res = await fetch('/api/applications');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ApplicationsListResponse;
}

/** S5 新建投递：初始态固定「待投递」，重复非终态记录返回 409 duplicate_active_application */
export async function createApplication(
  jobId: string,
  note?: string,
): Promise<ApplicationMutationResponse> {
  const res = await fetch('/api/applications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(note ? { jobId, note } : { jobId }),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ApplicationMutationResponse;
}

/** S5 状态流转：过服务端状态机校验，非法目标返回 409 illegal_status_transition */
export async function patchApplicationStatus(
  id: string,
  status: ApplicationStatus,
  note?: string,
): Promise<ApplicationMutationResponse> {
  const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(note !== undefined ? { status, note } : { status }),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ApplicationMutationResponse;
}

/** S5 删除单条投递记录，不存在返回 404 application_not_found */
export async function deleteApplicationRecord(id: string): Promise<ApplicationMutationResponse> {
  const res = await fetch(`/api/applications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ApplicationMutationResponse;
}

// ---- S7 求职决策 Agent 集群：后端无状态，阶段逐个人工门禁推进 ----

/** 集群蓝图：五阶段顺序、角色名、门禁标记与一句话职责（前端不硬编码阶段定义） */
export async function fetchClusterBlueprint(jobId: string): Promise<ClusterBlueprintResponse> {
  const res = await fetch(`/api/cluster/${encodeURIComponent(jobId)}/blueprint`);
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ClusterBlueprintResponse;
}

/** 跑单阶段：幂等，可重复调用；引擎失败时 item.status='failed'，HTTP 仍为 200 */
export async function runClusterStage(
  jobId: string,
  stageKey: string,
): Promise<ClusterStageResponse> {
  const res = await fetch(
    `/api/cluster/${encodeURIComponent(jobId)}/stages/${encodeURIComponent(stageKey)}/run`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(withProfileBody({})),
    },
  );
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ClusterStageResponse;
}

/** 聚合备战包 JSON */
export async function fetchBattlePack(jobId: string): Promise<BattlePackResponse> {
  const res = await fetch(`/api/cluster/${encodeURIComponent(jobId)}/battle-pack`, {
    headers: profileHeaderInit(),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as BattlePackResponse;
}

/** 拉取当前档案的备战包 Markdown 原文，供下载和复制共用。 */
export async function fetchBattlePackMarkdown(jobId: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`/api/cluster/${encodeURIComponent(jobId)}/battle-pack.md`, {
    headers: profileHeaderInit(),
    signal,
  });
  if (!res.ok) return readEnvelopeError(res);
  return res.text();
}

// ---- S8 多岗位横向对比决策台：纯规则聚合 getMatch 产物，不新增 LLM 调用 ----

/** 生成横向对比：jobIds 须为 2–5 个去重岗位 id；400/404 走 {error:{code,message}} 信封 */
export async function fetchComparison(jobIds: string[]): Promise<ComparisonResponse> {
  const res = await fetch('/api/compare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withProfileBody({ jobIds })),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as ComparisonResponse;
}

/** 拉取对比 CSV 文本（后端已带 UTF-8 BOM，前端直接 Blob 下载即可 Excel 兼容） */
export async function exportComparisonCsv(jobIds: string[]): Promise<string> {
  const res = await fetch('/api/compare/csv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(withProfileBody({ jobIds })),
  });
  if (!res.ok) return readEnvelopeError(res);
  return res.text();
}

// ---- S9 求职全景仪表盘：只读聚合投递看板与评分引擎产物，不新增模型调用、不做任何写操作 ----

/** 拉取全景仪表盘总览：漏斗/分数分布/能力缺口/待办四块只读视图，降级标识原样透传 */
export async function fetchDashboardOverview(): Promise<DashboardOverviewResponse> {
  const res = await fetch('/api/dashboard/overview', { headers: profileHeaderInit() });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as DashboardOverviewResponse;
}

// ---- S15 我的档案：内存 store 校正闭环，错误统一走 {error:{code,message}} 信封 ----

/** 拉取当前候选人档案与 edited 标识（内存 store，进程重启回种子） */
export async function fetchCurrentCandidate(): Promise<CandidateProfileResponse> {
  const res = await fetch('/api/candidate');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as CandidateProfileResponse;
}

/** 保存人工校正：可全量或部分字段；id 锁死/source 托管由服务端保证 */
export async function saveCandidate(patch: SaveCandidateRequest): Promise<CandidateProfileResponse> {
  const res = await fetch('/api/candidate', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as CandidateProfileResponse;
}

/** 把 S14 解析结果映射为 Candidate 草稿：只返回草稿，不写 store */
export async function buildCandidateDraft(parsed: ParsedResume, resumeText?: string): Promise<CandidateDraftResponse> {
  const res = await fetch('/api/candidate/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(resumeText === undefined ? { parsed } : { resumeText }),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as CandidateDraftResponse;
}

/** 仅重置候选人种子档案（不影响投递记录），供编辑器二次确认后调用 */
export async function resetCandidate(): Promise<CandidateResetResponse> {
  const res = await fetch('/api/candidate/reset', { method: 'POST' });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as CandidateResetResponse;
}

// ---- S55 简历岗位推荐：规则层对引擎可选岗位全量打分排序，不调用 LLM、不落库 ----

/** 用当前编辑稿正文生成岗位推荐；简历未识别学历时须带 education */
export async function fetchResumeRecommendations(
  payload: RecommendRequest,
): Promise<RecommendResponse> {
  const res = await fetch('/api/resume/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as RecommendResponse;
}

// ---- S42 循岗助手模型问答：Key 只随本次请求体传递，前端不持久化到任何服务端存储 ----

/** POST /api/assistant/chat 请求体：凭据由用户在面板临时填写，服务端不落盘 */
export interface AssistantChatRequestPayload {
  baseUrl: string;
  apiKey: string;
  model: string;
  question: string;
}

/** 模型回答正文；notice 为固定的「AI 生成，仅供参考」标注 */
export interface AssistantChatItem {
  answer: string;
  model: string;
  generatedAt: string;
  notice: string;
}

/** 响应信封：configured 是服务端对「是否带可用凭据」的唯一回执，正文永不回显 Key */
export interface AssistantChatResponse {
  configured: boolean;
  degraded: boolean;
  degradeReason: string | null;
  item: AssistantChatItem | null;
  /** 降级时的面向用户文案（超时/HTTP/网络/载荷异常） */
  message?: string;
}

/** 开放式问题交给用户自填模型；未配置/降级由调用方回落既有意图路由 */
export async function fetchAssistantModelReply(
  payload: AssistantChatRequestPayload,
): Promise<AssistantChatResponse> {
  const res = await fetch('/api/assistant/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as AssistantChatResponse;
}
