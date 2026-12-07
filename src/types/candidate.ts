// 表 2 · candidate：求职者档案（固定虚构候选人「李明」）
import type {
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
} from './common';

/** 一段虚构经历，必须含量化指标 */
export interface ExperienceItem {
  /** 经历类型：实习 / 项目 / 竞赛 / 校园 */
  kind: '实习' | '项目' | '竞赛' | '校园';
  /** 虚构组织或项目名 */
  name: string;
  /** 担任角色 */
  role: string;
  /** 起止时间，如 2025.07–2025.09 */
  period: string;
  /** 经历描述 */
  description: string;
  /** 量化指标（至少 1 条，供证据链引用） */
  metrics: string[];
}

export interface Candidate {
  /** 候选人 id，固定 CAND-LIMING */
  id: string;
  /** 固定虚构姓名「李明」 */
  name: '李明';
  /** 目标方向（可多选） */
  targetDirections: JobDirection[];
  /** 偏好城市 */
  preferredCities: string[];
  /** 学历 */
  education: EducationLevel;
  /** 毕业届别 */
  cohort: GraduationCohort;
  /** 技能清单 */
  skills: string[];
  /** 3–4 段虚构经历，每段含量化指标 */
  experiences: ExperienceItem[];
  /** 来源（固定标注虚构） */
  source: SeedSource;
}
