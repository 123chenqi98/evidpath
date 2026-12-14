// 表 1 · jobs：虚构 JD 样例和真实招聘记录（含校招与实习）
import type {
  CampusRecruitType,
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
} from './common';

/** S16 多源聚合：岗位来源归属（可选字段，种子岗缺省时按既有外观渲染） */
export interface JobOrigin {
  /** 来源归属：种子虚构岗或远程真实岗 */
  kind: 'seed' | 'remote';
  /** 来源展示名，如「实习面经看板」 */
  sourceLabel: string;
  /** 远程快照时间（ISO 字符串），种子岗可不填 */
  snapshotAt?: string;
  /** 真实投递外链，远程岗填写；种子岗为 null/缺省 */
  applyUrl?: string | null;
  /** 公告原文链接 */
  announcementUrl?: string | null;
  /** 投递截止时间原文 */
  deadline?: string | null;
}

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
  educationRequired: EducationLevel | '未注明';
  /** 毕业届别要求，如「2027 届」 */
  cohortRequired: GraduationCohort;
  /** 岗位方向 */
  direction: JobDirection | '其他';
  /** 校招批次或飞书原表的实习类别 */
  recruitType: CampusRecruitType | '实习' | '日常实习' | '暑期实习' | '寒假实习' | '转正实习';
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
  /** S16 来源归属：种子岗装配 seed，远程岗装配 remote；旧数据缺省不影响既有渲染 */
  origin?: JobOrigin;
}
