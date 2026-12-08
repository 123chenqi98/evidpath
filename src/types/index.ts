// 四张表类型统一出口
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
