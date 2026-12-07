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
export type { ApplicationStatus, Application } from './applications';
export type {
  ParsedRiskClue,
  ParsedHardGates,
  ParsedJobProfile,
  ParsedResumeBasic,
  ParsedExperience,
  ParsedResume,
} from './parsed';
