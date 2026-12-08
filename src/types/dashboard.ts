// S9 求职全景仪表盘前端契约：后端只做 applications store 与 getMatch 产物的只读纯函数聚合，
// 前端持有结构类型；仪表盘不建单、不改状态、不持久化，所有写操作仍回流投递看板。
import type { MatchDecision, MatchDimension } from './matchResults';
import type { ApplicationStatus } from './applications';

/** 漏斗单态计数（七态固定顺序由后端 APPLICATION_STATUSES 保证） */
export interface DashboardFunnelStage {
  status: ApplicationStatus;
  count: number;
}

/** 主链相邻阶段转化率；分母为 0 时 rate=null 且 denominatorZero=true */
export interface DashboardConversion {
  from: ApplicationStatus;
  to: ApplicationStatus;
  fromCount: number;
  toCount: number;
  rate: number | null;
  denominatorZero: boolean;
}

export interface DashboardFunnel {
  stages: DashboardFunnelStage[];
  total: number;
  conversions: DashboardConversion[];
}

/** 分数分桶键（与 server/dashboard/dashboardConstants.js 的 SCORE_BUCKETS 对齐） */
export type DashboardScoreBucketKey = 'high' | 'mid' | 'low';

/** 单岗分数行；无 MatchResult 时 available=false 走空态 */
export interface DashboardJobScore {
  jobId: string;
  title: string | null;
  available: boolean;
  totalScore: number | null;
  decision: MatchDecision | null;
  bucket: DashboardScoreBucketKey | null;
}

export interface DashboardBucketCount {
  key: DashboardScoreBucketKey;
  label: string;
  count: number;
}

export interface DashboardDecisionCount {
  decision: MatchDecision;
  count: number;
}

export interface DashboardScoreDistribution {
  jobScores: DashboardJobScore[];
  bucketCounts: DashboardBucketCount[];
  decisionCounts: DashboardDecisionCount[];
  matchedJobCount: number;
  missingJobIds: string[];
}

/** 能力缺口证据：后端取自 MatchResult 的真实 JD/简历原文子串 */
export interface DashboardGapEvidence {
  jobId: string;
  jdQuote: string;
  candidateQuote: string;
}

export interface DashboardCapabilityGap {
  dimension: MatchDimension;
  occurrenceCount: number;
  avgScore: number;
  jobs: string[];
  evidenceHints: DashboardGapEvidence[];
}

/** 待办项：合法下一步唯一来自服务端状态机 nextStatuses，前端只读展示 */
export interface DashboardTodo {
  applicationId: string;
  jobId: string;
  title: string | null;
  status: ApplicationStatus;
  nextStatuses: ApplicationStatus[];
  note: string;
}

/** GET /api/dashboard/overview 的 item 形状 */
export interface DashboardOverview {
  engineVersion: string;
  funnel: DashboardFunnel;
  scoreDistribution: DashboardScoreDistribution;
  capabilityGaps: DashboardCapabilityGap[];
  todos: DashboardTodo[];
  overallDegraded: boolean;
}

/** GET /api/dashboard/overview 响应信封 */
export interface DashboardOverviewResponse {
  source: 'fictional_seed';
  engineVersion: string;
  degraded: boolean;
  degradeReason: string | null;
  item: DashboardOverview;
}
