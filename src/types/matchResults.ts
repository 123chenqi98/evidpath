// 表 3 · match_results：人岗匹配结果（本会话仅定义类型，不实现任何评分逻辑）

/**
 * 五个评分维度（口径暂定，S3 评分引擎会话可在决策门调整）：
 * education 学历匹配 / cohort 届别匹配 / skill 技能匹配 /
 * city 城市匹配 / direction 方向匹配
 */
export type MatchDimension = 'education' | 'cohort' | 'skill' | 'city' | 'direction';

export const MATCH_DIMENSION_LABEL: Record<MatchDimension, string> = {
  education: '学历匹配',
  cohort: '届别匹配',
  skill: '技能匹配',
  city: '城市匹配',
  direction: '方向匹配',
};

/** 单维度评分与证据引用 */
export interface DimensionScore {
  dimension: MatchDimension;
  /** 0–100 分 */
  score: number;
  /** 证据引用：JD 原文片段 */
  jdQuote: string;
  /** 证据引用：候选人事实片段（经历/技能原文） */
  candidateQuote: string;
  /** 判定结论 */
  verdict: '满足' | '部分满足' | '缺失' | '硬伤';
}

/** 决策建议档位 */
export type MatchDecision = '冲刺' | '匹配' | '保底' | '不建议';

export interface MatchResult {
  /** 结果 id，形如 MATCH-JOB-001 */
  id: string;
  jobId: string;
  candidateId: string;
  /** 五维分数与证据 */
  dimensions: DimensionScore[];
  /** 总分（0–100，S3 实现计算口径） */
  totalScore: number;
  /** 风险标签 */
  riskTags: string[];
  /** 决策建议 */
  decision: MatchDecision;
  /** 结论文字（可回溯证据链，S3 生成） */
  summary: string;
}
