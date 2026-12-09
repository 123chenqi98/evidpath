// 共享枚举与基础类型（四张表通用）

/** 学历层次（有序，门槛比较时按此顺序） */
export type EducationLevel = '大专' | '本科' | '硕士' | '博士';

/** 毕业届别，如 2027 届 */
export type GraduationCohort = string;

/** 岗位方向（与候选人目标方向共用同一口径） */
export type JobDirection = '数据分析' | 'AI 数据分析' | 'BI 分析' | '数据研发';

/** 校招类型（本产品只收录校招岗，不含实习） */
export type CampusRecruitType = '秋招' | '春招' | '提前批';

/** 数据来源标注（S16 放宽为 boolean：种子岗 true，ai-job 远程真实岗 false） */
export type SeedSource = {
  /** 虚构标注：种子岗恒为 true，远程聚合岗为 false */
  isFictional: boolean;
  /** 来源说明，例如「虚构校招 JD 种子」 */
  label: string;
};

/** ISO 时间字符串 */
export type ISOTimestamp = string;
