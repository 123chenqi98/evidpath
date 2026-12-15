// S7 求职决策 Agent 集群前端契约：阶段定义来自后端蓝图，前端只持有结构类型与状态机枚举。
import type { MatchDecision, MatchResult } from './matchResults';
import type { TargetedResumePlan } from './plan';
import type { InterviewPrep } from './interview';

/** 五阶段键（顺序与 server/orchestrator/clusterConstants.js 对齐） */
export type ClusterStageKey = 'screen' | 'diagnose' | 'plan' | 'interview' | 'track';

/** 前端阶段状态机：待执行 / 进行中 / 待批准（门禁）/ 已完成 / 失败 / 已驳回（待重跑） */
export type ClusterStageStatus =
  | 'pending'
  | 'running'
  | 'blocked'
  | 'done'
  | 'failed'
  | 'rejected';

/** S17 审阅决定：门禁批准或驳回 */
export type ClusterReviewDecision = 'approved' | 'rejected';

/**
 * S17 审阅轨迹记录：只活在 useReducer 内存，刷新即重置（无 localStorage）。
 * at 毫秒时间戳由组件层 Date.now() 注入，reducer 纯函数自身不取时。
 */
export interface ClusterReviewRecord {
  stageKey: ClusterStageKey;
  decision: ClusterReviewDecision;
  /** rejected 时必填非空字符串（trim 后 ≥ 2 字符）；approved 为 null */
  reason: string | null;
  at: number;
}

/** 蓝图中的单阶段定义（角色、职责、门禁均由后端下发） */
export interface ClusterBlueprintStage {
  stageKey: ClusterStageKey;
  role: string;
  order: number;
  gate: boolean;
  responsibility: string;
}

export interface ClusterBlueprint {
  engineVersion: string;
  stages: ClusterBlueprintStage[];
}

/** S58 响应来源：S56 起真实岗位与夹具岗位同链路，服务端按来源回传 real_catalog */
export type ClusterResponseSource = 'real_catalog' | 'fictional_seed';

export interface ClusterBlueprintResponse {
  source: ClusterResponseSource;
  engineVersion: string;
  item: ClusterBlueprint;
}

/** 证据引用：jd/candidate 双向引用或单原文引用，定位串指向 output 内路径 */
export interface ClusterEvidenceRef {
  refKey: string;
  source: 'dual' | 'jd' | 'candidate' | 'deduction' | 'summary';
  label?: string;
  locator: string;
  jdQuote?: string;
  candidateQuote?: string;
  quote?: string;
  jdQuoteCount?: number;
  candidateQuoteCount?: number;
  quoteCount?: number;
}

/** 筛选官硬门槛逐项核对结论 */
export interface ClusterGateCheck {
  gate: 'education' | 'cohort' | 'city';
  label: string;
  required: string;
  actual: string;
  pass: boolean;
  jdQuote: string;
  candidateQuote: string;
}

export interface ClusterScreenOutput {
  parserVersion: string;
  resumeParserVersion: string;
  checks: ClusterGateCheck[];
  allPassed: boolean;
  hardGates: {
    education: string | null;
    cohort: string | null;
    city: string | null;
  };
}

/** 追踪官只读建议（suggestedStatus 必须是投递状态机合法状态） */
export interface ClusterTrackRecommendation {
  suggestJoin: boolean;
  suggestedStatus: string;
  suggestedNote: string;
  riskReminders: string[];
}

export interface ClusterTrackOutput {
  decision: MatchDecision;
  totalScore: number;
  riskTags: string[];
  recommendation: ClusterTrackRecommendation;
}

/** 五阶段 output 联合类型 */
export type ClusterStageOutput =
  | ClusterScreenOutput
  | MatchResult
  | TargetedResumePlan
  | InterviewPrep
  | ClusterTrackOutput;

export interface ClusterStageError {
  code: string;
  message: string;
}

/** POST /api/cluster/:jobId/stages/:stageKey/run 的 item 形状 */
export interface ClusterStageResult {
  stageKey: ClusterStageKey;
  role: string;
  status: 'done' | 'failed';
  degraded: boolean;
  degradeReason: 'llm_not_configured' | 'llm_unreachable' | 'llm_invalid_payload' | 'stage_engine_error' | null;
  output: ClusterStageOutput | null;
  evidenceRefs: ClusterEvidenceRef[];
  error?: ClusterStageError;
}

export interface ClusterStageResponse {
  source: ClusterResponseSource;
  engineVersion: string;
  degraded: boolean;
  degradeReason: ClusterStageResult['degradeReason'];
  item: ClusterStageResult;
}

/** 岗位备战包 */
export interface BattlePack {
  jobId: string;
  jobTitle: string;
  candidateName: string;
  generatedAt: string;
  engineVersion: string;
  overallDegraded: boolean;
  stages: ClusterStageResult[];
  decision: MatchDecision | null;
  totalScore: number | null;
  summary: string | null;
}

export interface BattlePackResponse {
  source: ClusterResponseSource;
  engineVersion: string;
  degraded: boolean;
  item: BattlePack;
}
