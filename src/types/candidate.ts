// 表 2 · candidate：求职者档案
// S15 起 name/targetDirections 放宽为自由文本，承载真实简历校正后的档案（D2）
import type { EducationLevel, GraduationCohort, SeedSource } from './common';

/** 一段真实经历，必须含量化指标 */
export interface ExperienceItem {
  /** 经历类型：实习 / 项目 / 竞赛 / 校园 */
  kind: '实习' | '项目' | '竞赛' | '校园';
  /** 组织或项目名 */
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
  /** 候选人 id，服务端锁定为本机档案 id */
  id: string;
  /** 姓名（S15 放宽为自由文本，支持真实简历校正） */
  name: string;
  /** 目标方向（可多选；S15 放宽为自由文本，真实简历方向可能超出既有枚举） */
  targetDirections: string[];
  /** 偏好城市 */
  preferredCities: string[];
  /** 学历 */
  education: EducationLevel;
  /** 毕业届别 */
  cohort: GraduationCohort;
  /** 技能清单 */
  skills: string[];
  /** 3–4 段经历，每段含量化指标 */
  experiences: ExperienceItem[];
  /** 来源标注（真实档案 isFictional=false） */
  source: SeedSource;
}
