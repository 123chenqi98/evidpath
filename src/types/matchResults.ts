// 表 3 · match_results：人岗匹配结果
// S3 按 S1 注释预留的调整权，将五维口径定稿为 D1–D5 混合评分模型；
// MatchResult 外壳字段（id/jobId/candidateId/dimensions/totalScore/riskTags/decision/summary）保持不变，
// DimensionScore 保留全部既有字段，仅增量扩展权重、判定层、口径与扣分项。

/**
 * 五个评分维度（S3 定稿）：
 * D1 硬门槛匹配（学历/届别/城市，纯规则）
 * D2 技能覆盖（必备/加分技能，规则为主）
 * D3 经历相关度（LLM 语义，双向原文引用）
 * D4 量化成果强度（规则启发式 + LLM 叙述）
 * D5 风险与适配（规则线索 + LLM 综合叙述）
 */
export type MatchDimension =
  | 'd1HardGate'
  | 'd2Skill'
  | 'd3Experience'
  | 'd4Quantitative'
  | 'd5RiskFit';

export const MATCH_DIMENSION_LABEL: Record<MatchDimension, string> = {
  d1HardGate: 'D1 硬门槛匹配',
  d2Skill: 'D2 技能覆盖',
  d3Experience: 'D3 经历相关度',
  d4Quantitative: 'D4 量化成果强度',
  d5RiskFit: 'D5 风险与适配',
};

/** 五维权重（页面公示，之和为 1） */
export const DIMENSION_WEIGHT: Record<MatchDimension, number> = {
  d1HardGate: 0.2,
  d2Skill: 0.2,
  d3Experience: 0.25,
  d4Quantitative: 0.2,
  d5RiskFit: 0.15,
};

/** 每个维度的判定层与口径说明（页面公示） */
export const DIMENSION_META: Record<
  MatchDimension,
  { layer: 'rule' | 'llm' | 'hybrid'; rationale: string }
> = {
  d1HardGate: {
    layer: 'rule',
    rationale: '纯规则判定：学历层次比较、毕业届别精确匹配、偏好城市包含岗位城市，三项加权。',
  },
  d2Skill: {
    layer: 'rule',
    rationale: '规则计算：必备技能词集交集覆盖率占 85%，加分技能覆盖率占 15%；LLM 仅可补充近义映射建议。',
  },
  d3Experience: {
    layer: 'llm',
    rationale: 'LLM 语义判定：经历与岗位职责的相关度，结论必须同时引用 JD 原文与简历原文，缺证据即丢弃。',
  },
  d4Quantitative: {
    layer: 'hybrid',
    rationale: '规则启发式：量化指标数量、幅度（百分比/倍数/量级）与业务动作词密度打分，LLM 仅补充叙述。',
  },
  d5RiskFit: {
    layer: 'hybrid',
    rationale: '规则线索：S2 风险词典命中数量扣分，LLM 结合候选人画像综合叙述适配度。',
  },
};

/** 单维度评分与证据引用 */
export interface DimensionScore {
  dimension: MatchDimension;
  /** 0–100 分 */
  score: number;
  /** 权重（0–1，取自 DIMENSION_WEIGHT） */
  weight: number;
  /** 判定层：rule 纯规则 / llm 语义层 / hybrid 规则+叙述 */
  layer: 'rule' | 'llm' | 'hybrid';
  /** 判定口径说明（本维度测什么、引用了什么） */
  rationale: string;
  /** 证据引用：JD 原文片段（必须是 JD 原文的真实子串） */
  jdQuote: string;
  /** 证据引用：候选人事实片段（经历/技能/指标原文的真实子串） */
  candidateQuote: string;
  /** 判定结论 */
  verdict: '满足' | '部分满足' | '缺失' | '硬伤';
  /** 扣分项说明（无扣分为空数组） */
  deductions: string[];
  /** LLM 近义技能映射建议（仅 D2 可能出现，规则层结果不含此字段） */
  synonymSuggestions?: string[];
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
  /** 总分（0–100，五维加权求和） */
  totalScore: number;
  /** 风险标签 */
  riskTags: string[];
  /** 决策建议 */
  decision: MatchDecision;
  /** 结论文字（可回溯证据链） */
  summary: string;
}
