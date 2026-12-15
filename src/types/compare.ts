// S8 多岗位横向对比决策台前端契约：后端只做 getMatch 产物的纯规则聚合，前端持有结构类型。
import type { DimensionScore, MatchDecision, MatchDimension } from './matchResults';

/** 对比行状态：正常装配 / 单岗引擎异常被收敛 */
export type CompareRowStatus = 'ok' | 'failed';

/** 行内证据提示：权重最高两个维度的 JD 原文子串（后端取自 MatchResult，保证真实） */
export interface CompareEvidenceHint {
  dimension: MatchDimension;
  score: number;
  verdict: DimensionScore['verdict'];
  jdQuote: string;
}

/** 单个岗位的对比行 */
export interface CompareRow {
  jobId: string;
  title: string | null;
  company: string | null;
  city: string | null;
  status: CompareRowStatus;
  decision: MatchDecision | null;
  totalScore: number | null;
  hardGateVerdict: DimensionScore['verdict'] | null;
  dimensionScores: Record<MatchDimension, number | null>;
  riskTags: string[];
  evidenceHints: CompareEvidenceHint[];
  /** 仅 status='failed' 时存在 */
  error?: { code: string; message: string };
}

/** 分数分桶键（与 server/compare/compareConstants.js 的 SCORE_BUCKETS 对齐） */
export type CompareScoreBucket = 'high' | 'mid' | 'low';

/** 推荐排序条目（确定性排序，带名次） */
export interface CompareRankingItem {
  rank: number;
  jobId: string;
  title: string;
  company: string;
  city: string;
  totalScore: number;
  scoreBucket: CompareScoreBucket;
  decision: MatchDecision;
  hardGateVerdict: DimensionScore['verdict'];
}

/** 首选推荐的原文证据（jd/candidate 双向引用） */
export interface CompareRecommendationEvidence {
  jobId: string;
  dimension: MatchDimension;
  jdQuote: string;
  candidateQuote: string;
}

export interface CompareRecommendation {
  topJobId: string;
  reason: string;
  evidence: CompareRecommendationEvidence[];
}

/** POST /api/compare 的 item 形状 */
export interface Comparison {
  engineVersion: string;
  candidateId: string;
  selectedJobIds: string[];
  deduped: boolean;
  rows: CompareRow[];
  ranking: CompareRankingItem[];
  recommendation: CompareRecommendation | null;
  overallDegraded: boolean;
  degradeReasons: string[];
  /** 全部岗位引擎异常时为 true，ranking 为空、recommendation 为 null */
  allFailed: boolean;
}

/** POST /api/compare 响应信封（S56 起真实岗位可对比，服务端回传 real_catalog） */
export interface ComparisonResponse {
  source: 'real_catalog' | 'fictional_seed';
  engineVersion: string;
  degraded: boolean;
  degradeReason: string | null;
  item: Comparison;
}
