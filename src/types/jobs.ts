// 表 1 · jobs：校招岗位（全部为虚构 JD 种子）
import type {
  CampusRecruitType,
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
} from './common';

export interface Job {
  /** 岗位 id，形如 JOB-001 */
  id: string;
  /** 虚构公司名（禁止真实公司） */
  company: string;
  /** 岗位名 */
  title: string;
  /** 工作城市 */
  city: string;
  /** 学历门槛 */
  educationRequired: EducationLevel;
  /** 毕业届别要求，如「2027 届」 */
  cohortRequired: GraduationCohort;
  /** 岗位方向 */
  direction: JobDirection;
  /** 校招类型 */
  recruitType: CampusRecruitType;
  /** JD 原文（每段不少于 150 字，供证据链回溯引用） */
  jdRawText: string;
  /** 职责摘要 */
  responsibilitySummary: string[];
  /** 要求摘要 */
  requirementSummary: string[];
  /** 必备技能 */
  requiredSkills: string[];
  /** 加分技能 */
  preferredSkills: string[];
  /** 风险线索（从 JD 原文提炼，如强度、派遣、口径模糊等） */
  riskClues: string[];
  /** 来源（固定标注虚构） */
  source: SeedSource;
}
