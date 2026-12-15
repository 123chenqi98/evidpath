// S56 真实岗位规则层引擎：真实招聘岗没有离线 fixture，用既有规则层纯函数产出
// MatchResult / 定向方案 / 面试题单，全程零 LLM、零 IO、零随机。
// 纪律：
// 1. 证据引用必须是 JD 原文或简历语料的真实子串，不编造任何要求、技能或结论；
// 2. 岗位缺字段时显式标「证据不足」，绝不把「没有要求」当作「满足要求」拿满分；
// 3. 只在 jobs 层做口径对齐与结果组装，不改写 scoring / planning 既有引擎逻辑。
import {
  DIMENSION_WEIGHT,
  ENGINE_VERSION,
} from '../scoring/scoringConstants.js';
import { buildRuleBase, computeTotal, decide } from '../scoring/ruleEngine.js';
import { buildPlanRuleBase } from '../planning/planEngine.js';
import { buildInterviewRuleBase } from '../planning/interviewEngine.js';

/** 规则层结果来源标识：响应信封以 degraded=true + 此原因说明「未走语义模型」 */
export const RULE_LAYER_ONLY = 'rule_layer_only';

const EDUCATION_RANK = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 届别写法归一：'27届' 与 '2027 届' 是同一届，写法差异不构成硬门槛硬伤。
 * 只做比较口径统一，不改写岗位原文，也不改变候选人档案。
 */
export function canonicalCohortYear(text) {
  const source = asText(text);
  const full = source.match(/(?:19|20)\d{2}/);
  if (full) return full[0];
  const short = source.match(/(\d{2})\s*届/);
  return short ? `20${short[1]}` : '';
}

/** 同一届时把岗位届别对齐为候选人写法，让硬门槛的精确比较只在「同届」内成立 */
function alignCohortForRules(job, candidate) {
  const jobYear = canonicalCohortYear(job.cohortRequired);
  const candidateYear = canonicalCohortYear(candidate.cohort);
  if (!jobYear || !candidateYear || jobYear !== candidateYear) return job;
  return { ...job, cohortRequired: candidate.cohort };
}

/** JD 证据锚点：优先取解析器切出的职责/要求句，回退 JD 原文首句，均为真实子串 */
function jdAnchor(job, parsedJob) {
  const points = [
    ...(parsedJob.responsibilityPoints ?? []),
    ...(parsedJob.requirementPoints ?? []),
  ];
  if (points.length > 0) return points[0];
  const sentences = asText(job.jdRawText)
    .split(/[。；;]/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  return sentences[0] ?? asText(job.jdRawText);
}

/** 候选人证据锚点：简历语料里的技能行（buildCandidateCorpus 恒定输出该行） */
function candidateAnchor(candidate) {
  return `技能清单：${candidate.skills.join('、')}`;
}

/** 学历未注明：该项不计分、不判硬伤，按证据不足中性处理 */
function reconcileHardGate(d1, job) {
  if (EDUCATION_RANK[job.educationRequired] !== undefined) return d1;
  const deductions = d1.deductions.filter((item) => !item.startsWith('学历 '));
  const cohortFailed = deductions.some((item) => item.startsWith('届别 '));
  const cityFailed = deductions.some((item) => item.startsWith('偏好城市'));
  const verdict = cohortFailed ? '硬伤' : cityFailed ? '部分满足' : '满足';
  return {
    ...d1,
    score: Math.min(100, d1.score + 40),
    verdict,
    rationale: `${d1.rationale}（岗位学历要求未注明，学历项按证据不足排除，不计分。）`,
    deductions: [...deductions, '岗位学历要求未注明，学历门槛按证据不足处理，该项不计分'],
  };
}

/** 技能要求缺失：不把空要求当满分覆盖，显式按证据不足计 0 分 */
function reconcileSkill(d2, parsedJob) {
  if ((parsedJob.requiredSkills ?? []).length > 0) return d2;
  return {
    ...d2,
    score: 0,
    verdict: '缺失',
    rationale: '岗位原文未包含可识别的技能要求，技能维度按证据不足计 0 分，不据此判断能力。',
    deductions: ['岗位原文未提供技能要求，无法评估技能覆盖'],
  };
}

/** D3 经历相关度：规则层用岗位要点词与简历语料的词面重合度，不冒充语义判定 */
function buildExperienceDimension(ruleBase, job, candidate, parsedJob) {
  const matched = ruleBase.d3Signal.matchedTerms;
  const score = ruleBase.d3Signal.score;
  const verdict = matched.length === 0 ? '缺失' : score >= 60 ? '满足' : '部分满足';
  return {
    dimension: 'd3Experience',
    weight: DIMENSION_WEIGHT.d3Experience,
    layer: 'rule',
    rationale:
      '规则层词面重合：岗位技能与职责要点词在简历语料中的命中比例；本岗位未接入语义模型，不做语义推断。',
    score,
    verdict,
    jdQuote: jdAnchor(job, parsedJob),
    candidateQuote: candidateAnchor(candidate),
    deductions:
      matched.length === 0 ? ['简历语料未命中岗位要点词，经历相关度按证据不足计'] : [],
  };
}

/** D5 风险与适配：规则层只看风险线索数量，不含语义叙述 */
function buildRiskDimension(ruleBase, job, candidate, parsedJob) {
  const clues = ruleBase.d5Signal.clues;
  const score = ruleBase.d5Signal.score;
  const verdict = clues.length === 0 ? '满足' : clues.length <= 2 ? '部分满足' : '缺失';
  return {
    dimension: 'd5RiskFit',
    weight: DIMENSION_WEIGHT.d5RiskFit,
    layer: 'rule',
    rationale: '规则层风险词典命中数扣分（每条 10 分，保底 40），不含语义适配叙述。',
    score,
    verdict,
    jdQuote: clues[0]?.evidence || jdAnchor(job, parsedJob),
    candidateQuote: candidateAnchor(candidate),
    deductions: clues.map((clue) => `命中风险线索：${clue.label}`),
  };
}

function buildSummary({ parsedJob, dimensions, totalScore, insufficient }) {
  const scores = dimensions
    .map((dimension) => `${dimension.dimension} ${dimension.score}`)
    .join(' / ');
  const parts = [`规则层五维得分：${scores}，加权总分 ${totalScore}。`];
  if (insufficient) {
    parts.push(
      '该岗位原文只包含公司、岗位名、学历、届别、城市等基础字段，未提供可识别的技能与职责要求，' +
        '技能与经历维度按证据不足处理，结论仅作硬门槛核对参考。',
    );
  } else {
    parts.push(
      `岗位原文可识别必备技能 ${parsedJob.requiredSkills.length} 项、职责要点 ` +
        `${parsedJob.responsibilityPoints.length} 条，证据引用均取自 JD 原文。`,
    );
  }
  parts.push('本结果由确定性规则层生成，未调用语义模型。');
  return parts.join('');
}

/**
 * 真实岗位规则层 MatchResult。
 * 返回形状与 getMatch 一致（result/degraded/degradeReason），调用方据 degraded 决定是否标注。
 */
export function buildRuleMatch({ job, candidate, parsedJob, parsedResume }) {
  const scoringJob = alignCohortForRules(job, candidate);
  const ruleBase = buildRuleBase({
    job: scoringJob,
    candidate,
    parsedJob,
    parsedResume,
  });

  const d1 = reconcileHardGate(ruleBase.d1, job);
  const d2 = reconcileSkill(ruleBase.d2, parsedJob);
  const d3 = buildExperienceDimension(ruleBase, job, candidate, parsedJob);
  const d4 = ruleBase.d4;
  const d5 = buildRiskDimension(ruleBase, job, candidate, parsedJob);
  const dimensions = [d1, d2, d3, d4, d5];
  const totalScore = computeTotal(dimensions);
  const insufficient =
    (parsedJob.requiredSkills ?? []).length === 0 &&
    (parsedJob.responsibilityPoints ?? []).length === 0;

  return {
    result: {
      id: `MATCH-${job.id}`,
      jobId: job.id,
      candidateId: candidate.id,
      engineVersion: ENGINE_VERSION,
      dimensions,
      totalScore,
      riskTags: ruleBase.d5Signal.riskTags,
      decision: decide(totalScore, d1.verdict),
      summary: buildSummary({ parsedJob, dimensions, totalScore, insufficient }),
      evidenceStatus: insufficient ? 'insufficient' : 'sufficient',
      layer: 'rule_only',
    },
    degraded: true,
    degradeReason: RULE_LAYER_ONLY,
  };
}

/** 真实岗位定向方案：完全复用 S4 规则层，不调用 LLM 润色 */
export function buildRulePlan({ job, candidate, parsedJob, parsedResume, matchResult }) {
  const result = buildPlanRuleBase({
    job,
    candidate,
    parsedJob,
    parsedResume,
    matchResult,
  });
  return {
    result: { ...result, degraded: true },
    degraded: true,
    degradeReason: RULE_LAYER_ONLY,
  };
}

/** 真实岗位面试题单：完全复用 S4 规则层，不调用 LLM 润色 */
export function buildRuleInterview({ job, candidate, parsedJob }) {
  const result = buildInterviewRuleBase({ job, candidate, parsedJob });
  return {
    result: { ...result, degraded: true },
    degraded: true,
    degradeReason: RULE_LAYER_ONLY,
  };
}
