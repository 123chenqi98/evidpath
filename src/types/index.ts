// 四张表类型统一出口
import type { Candidate, ExperienceItem } from './candidate';
import type { EducationLevel } from './common';
import type { ParsedResume } from './parsed';

export type {
  CampusRecruitType,
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
  ISOTimestamp,
} from './common';
export type { Job } from './jobs';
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
  ApplicationView,
  ApplicationsListResponse,
  ApplicationMutationResponse,
  DemoResetResponse,
  ApplicationErrorCode,
} from './applicationsView';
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

// ---- S15 我的档案：内存 store 校正闭环（本区块仅新增，不改既有类型）----

/** GET /api/candidate 与 PUT /api/candidate 成功信封 */
export interface CandidateProfileResponse {
  source: 'memory_store';
  /** 当前档案与种子是否不同 */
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
