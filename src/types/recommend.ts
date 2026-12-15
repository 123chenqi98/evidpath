// S55 简历岗位推荐：POST /api/resume/recommend 的请求与响应类型
// 与 server/recommend/recommendEngine.js 的输出结构一一对应；规则层估算，不含 LLM 语义层。
import type { MatchDecision, MatchDimension } from './matchResults';

export type RecommendHardGateKey = 'education' | 'cohort' | 'city';

/** 硬门槛单项：学历 / 届别 / 城市，detail 为规则事实的中文说明 */
export interface RecommendHardGateCheck {
  key: RecommendHardGateKey;
  label: string;
  passed: boolean;
  detail: string;
}

/** JD 命中词及其在简历原文中的引用 */
export interface RecommendTermHit {
  term: string;
  kind: 'skill' | 'duty';
  /** 命中词所在行的片段；全文找不到时为 null（例如命中来自结构化技能而非原文） */
  quote: string | null;
}

export interface RecommendItem {
  rank: number;
  jobId: string;
  title: string;
  company: string;
  city: string;
  direction: string;
  educationRequired: string;
  cohortRequired: string;
  /** 五维加权总分（D3/D5 为规则信号，未经 LLM 语义评分） */
  totalScore: number;
  /** 推荐档位：沿用评分引擎四档口径 */
  tier: MatchDecision;
  /** 学历与届别均满足为 true；城市不满足只扣分 */
  hardGatePassed: boolean;
  checks: RecommendHardGateCheck[];
  dimensions: Array<{ dimension: MatchDimension; score: number; weight: number }>;
  skills: {
    matchedRequired: string[];
    missingRequired: string[];
    matchedPreferred: string[];
  };
  experience: {
    termCount: number;
    hitCount: number;
    matchedTerms: RecommendTermHit[];
  };
  quantitative: { metricCount: number; magnitudeCount: number };
  risk: { score: number; tags: string[] };
  /** 推荐理由：只由规则事实拼装 */
  highlights: string[];
  /** 需要补强的缺口 */
  gaps: string[];
}

export interface RecommendCandidateSummary {
  name: string;
  education: string;
  cohort: string;
  targetDirections: string[];
  preferredCities: string[];
  skillCount: number;
  experienceCount: number;
}

export interface Recommendation {
  engineVersion: string;
  candidate: RecommendCandidateSummary;
  jobCount: number;
  passedCount: number;
  /** 硬门槛通过者在前，组内按总分降序 */
  items: RecommendItem[];
}

/** POST /api/resume/recommend 请求体：resumeText 为当前编辑稿正文 */
export interface RecommendRequest {
  resumeText: string;
  /** 简历未识别学历时必须显式选择，四值枚举之一 */
  education?: string;
}

export interface RecommendResponse {
  source: 'fictional_seed';
  engineVersion: string;
  item: Recommendation;
}
