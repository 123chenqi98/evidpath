// 四张表类型统一出口
import type { Candidate, ExperienceItem } from './candidate';
import type { EducationLevel } from './common';
import type { Job } from './jobs';
import type { ParsedResume } from './parsed';

export type {
  CampusRecruitType,
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
  ISOTimestamp,
} from './common';
export type { Job, JobOrigin, JobStatsResponse } from './jobs';
export type { Candidate, ExperienceItem } from './candidate';
export type {
  MatchDimension,
  DimensionScore,
  MatchDecision,
  MatchResult,
} from './matchResults';
export { MATCH_DIMENSION_LABEL, DIMENSION_WEIGHT, DIMENSION_META } from './matchResults';
export type { MatchResponse } from './scoring';
export type {
  PlanActionType,
  PlanSourceField,
  PlanAction,
  PlanStepKey,
  PlanStep,
  TargetedResumePlan,
  PlanResponse,
} from './plan';
export type {
  InterviewQuestionType,
  InterviewQuestion,
  InterviewQuestionGroup,
  InterviewPrep,
  InterviewResponse,
} from './interview';
export type { ApplicationStatus, Application } from './applications';
export type {
  ApplicationJobRef,
  ApplicationResumeRef,
  ApplicationView,
  ApplicationsListResponse,
  ApplicationMutationResponse,
  DemoResetResponse,
  ApplicationErrorCode,
} from './applicationsView';
export type {
  AuthUser,
  AuthStatusResponse,
  HealthResponse,
  ResumeVersionMeta,
  ResumeEditedPayload,
  ResumeVersionDetail,
  ResumeVersionListResponse,
  ResumeVersionResponse,
  ResumeVersionDetailResponse,
  SaveResumeVersionRequest,
} from './account';
export type {
  ParsedRiskClue,
  ParsedHardGates,
  ParsedJobProfile,
  ParsedResumeBasic,
  ParsedExperience,
  ParsedResume,
} from './parsed';
export type {
  ClusterStageKey,
  ClusterStageStatus,
  ClusterBlueprintStage,
  ClusterBlueprint,
  ClusterBlueprintResponse,
  ClusterEvidenceRef,
  ClusterGateCheck,
  ClusterScreenOutput,
  ClusterTrackRecommendation,
  ClusterTrackOutput,
  ClusterStageOutput,
  ClusterStageError,
  ClusterStageResult,
  ClusterStageResponse,
  BattlePack,
  BattlePackResponse,
} from './cluster';
export type {
  CompareRowStatus,
  CompareEvidenceHint,
  CompareRow,
  CompareScoreBucket,
  CompareRankingItem,
  CompareRecommendationEvidence,
  CompareRecommendation,
  Comparison,
  ComparisonResponse,
} from './compare';
export type {
  DashboardFunnelStage,
  DashboardConversion,
  DashboardFunnel,
  DashboardScoreBucketKey,
  DashboardJobScore,
  DashboardBucketCount,
  DashboardDecisionCount,
  DashboardScoreDistribution,
  DashboardGapEvidence,
  DashboardCapabilityGap,
  DashboardTodo,
  DashboardOverview,
  DashboardOverviewResponse,
} from './dashboard';
export type {
  AssistantIntent,
  AssistantRouteReason,
  RouteEntities,
  IntentRoute,
  JobsListResponse,
  AssistantNavTarget,
  AssistantCardKind,
  AssistantJobBrief,
  AssistantCard,
  AssistantMessageKind,
  AssistantMessage,
  AssistantChatState,
} from './assistant';
export type {
  RecommendHardGateKey,
  RecommendHardGateCheck,
  RecommendTermHit,
  RecommendItem,
  RecommendCandidateSummary,
  Recommendation,
  RecommendRequest,
  RecommendResponse,
} from './recommend';

// ---- S15 我的档案：内存 store 校正闭环（本区块仅新增，不改既有类型）----

/** GET /api/candidate 与 PUT /api/candidate 成功信封 */
export interface CandidateProfileResponse {
  /** memory_store = 本机共享内存模式；user_store = 账号 SQLite 模式 */
  source: 'memory_store' | 'user_store';
  /** 当前档案与种子/空白档案是否不同 */
  edited: boolean;
  item: Candidate;
}

/** POST /api/candidate/reset 响应：仅档案回种子，不影响投递记录 */
export interface CandidateResetResponse {
  reset: true;
  edited: false;
  item: Candidate;
}

/** PUT /api/candidate 请求体：全量或仅含可编辑字段的部分字段；id/source 由服务端托管 */
export interface SaveCandidateRequest {
  name?: string;
  education?: EducationLevel;
  cohort?: string;
  targetDirections?: string[];
  preferredCities?: string[];
  skills?: string[];
  experiences?: ExperienceItem[];
}

/** POST /api/candidate/draft 请求体：S14 解析结果 */
export interface CandidateDraftRequest {
  parsed: ParsedResume;
}

/** POST /api/candidate/draft 响应：Candidate 草稿，不写 store */
export interface CandidateDraftResponse {
  source: 'memory_store';
  item: Candidate;
}

/** 档案接口错误码，与服务端 {error:{code,message}} 信封对齐 */
export type CandidateErrorCode =
  | 'invalid_request_body'
  | 'invalid_education'
  | 'invalid_experience_kind'
  | 'candidate_id_locked';

// ---- S16 岗位池多源聚合：聚合目录信封（本区块仅新增，不改既有类型）----

/** 目录来源计数项：远程降级为 0 条时 sources 中不出现 remote 项 */
export interface JobCatalogSource {
  kind: 'seed' | 'remote';
  label: string;
  count: number;
}

/** 远程降级机器可读原因，与服务端 aiJobAdapter 错误码一一对齐 */
export type JobCatalogDegradeReason =
  | 'aijob_timeout'
  | 'aijob_http_error'
  | 'aijob_bad_payload'
  | 'aijob_unreachable'
  | 'feishu_snapshot_invalid';

/** GET /api/jobs 聚合目录信封：远程校招岗在前、种子岗在后；故障时 degraded=true 且 HTTP 仍 200 */
export interface JobCatalogResponse {
  source: 'aggregated_catalog';
  snapshotAt: string | null;
  catalogMode?: 'feishu_snapshot';
  degraded: boolean;
  degradeReason: JobCatalogDegradeReason | null;
  /** 预留翻页字段，本任务不做加载更多，远程第一页拉完通常为 true */
  hasMore: boolean;
  pageToken: string | null;
  count: number;
  sources: JobCatalogSource[];
  items: Job[];
}
