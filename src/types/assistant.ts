// S11 循岗助手类型契约：确定性意图路由 + 浮层消息/动作卡。
// 纪律：助手只读不代写，所有业务数据来自现有接口信封；动作卡只携带深链目标，不持有视图状态。
import type { TabKey } from '@/app/navConfig';
import type { ComparisonResponse, DashboardOverviewResponse, Job, MatchResponse } from '@/types';

/** 七意图：与 S11 任务书路由表严格一致，不允许私自扩展第八种 */
export type AssistantIntent =
  | 'help'
  | 'find_jobs'
  | 'match'
  | 'compare'
  | 'progress'
  | 'resume'
  | 'unknown';

/** 路由判定原因：ok 走正常编排，其余为不触网的澄清/兜底分支 */
export type AssistantRouteReason =
  | 'ok'
  | 'missing_job_id'
  | 'job_id_not_found'
  | 'compare_too_few'
  | 'compare_too_many'
  | 'unrecognized';

export interface RouteEntities {
  /** 正则提取并归一化（大写带连字符 JOB-001）后的全部岗位 id，按首次出现顺序去重 */
  jobIds: string[];
  /** 其中存在于虚构种子岗位的 id */
  validJobIds: string[];
  /** 语法合法但种子中不存在的 id */
  invalidJobIds: string[];
  /** find_jobs 的自由关键词：已剔除指令词、标点与岗位 id 片段 */
  keyword: string;
}

export interface IntentRoute {
  intent: AssistantIntent;
  entities: RouteEntities;
  reason: AssistantRouteReason;
}

/** GET /api/jobs 列表信封（S11 唯一新增 api 封装 fetchJobs 的返回类型） */
export interface JobsListResponse {
  source: 'fictional_seed';
  count: number;
  items: Job[];
}

/** 深链目标：tab 必须取自 navConfig 的 TabKey；payload 预留给后续模块无缝对接 */
export interface AssistantNavTarget {
  tab: TabKey;
  payload?: Record<string, unknown>;
}

/** 动作卡种类：静态说明卡与数据卡共用一套渲染外壳 */
export type AssistantCardKind =
  | 'help'
  | 'jobs'
  | 'match'
  | 'compare'
  | 'progress'
  | 'resume'
  | 'clarify'
  | 'unknown';

/** 找岗位卡片里的岗位简卡（最多 3 条，仅展示列表接口真实字段） */
export interface AssistantJobBrief {
  id: string;
  title: string;
  company: string;
  city: string;
  direction: string;
}

export interface AssistantCard {
  kind: AssistantCardKind;
  /** 数据卡透传接口 degraded 并展示「离线分析快照」；无接口的静态卡为 null（不展示徽标） */
  degraded: boolean | null;
  /** 摘要/澄清/兜底文案 */
  text: string;
  /** 深链目标；help/unknown/clarify 等无需跳转时为 null */
  nav: AssistantNavTarget | null;
  /** 可识别指令示例（help/unknown/clarify 卡使用） */
  suggestions?: string[];
  jobs?: AssistantJobBrief[];
  match?: MatchResponse;
  comparison?: ComparisonResponse;
  dashboard?: DashboardOverviewResponse;
}

export type AssistantMessageKind = 'text' | 'action' | 'error' | 'pending';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  kind: AssistantMessageKind;
  /** 用户原文 / 助手文本 / 占位与错误文案 */
  text: string;
  /** kind='action' 时携带的结构化动作卡 */
  card?: AssistantCard;
  /** 错误卡重试时重放的原始提问 */
  retryText?: string;
  createdAt: number;
}

export interface AssistantChatState {
  messages: AssistantMessage[];
  /** 是否存在等待接口返回的占位消息，同一时刻只允许一个在途请求 */
  pending: boolean;
}
