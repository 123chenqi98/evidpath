// 循岗 EvidPath · S55 简历岗位推荐引擎（纯函数、无状态、零 LLM、零 IO）
// 纪律：
// - 只复用既有确定性规则层（parseJobProfile / buildRuleBase / computeTotal / decide / d3Heuristic），不重写评分口径；
// - 推荐语只由规则层事实拼装（硬门槛三项、技能覆盖、JD 词命中、量化指标、风险线索），禁止杜撰；
// - 同输入同输出：不读时钟、不随机、不缓存，可在 node 环境直接单测。
import { parseJobProfile } from '../parsers/jobParser.js';
import { EDUCATION_LEVELS } from '../parsers/lexicons.js';
import { buildCandidateFromParsed, CandidateStoreError } from '../candidate/profileRules.js';
import { buildRuleBase, computeTotal, decide, d3Heuristic } from '../scoring/ruleEngine.js';
import { DIMENSION_ORDER, DIMENSION_WEIGHT } from '../scoring/scoringConstants.js';

export const RECOMMEND_ENGINE_VERSION = 'recommend-engine/v1';
/** JD 命中词最多展示数 */
export const RECOMMEND_MAX_TERMS = 8;
/** 简历原文引用的最大长度 */
export const RECOMMEND_QUOTE_MAX_LENGTH = 80;

// 学历层次有序表：与 ruleEngine.scoreD1 的 EDUCATION_RANK 同值同口径（此处独立声明，不改既有引擎）
const EDUCATION_RANK = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

/**
 * 推荐档案补全：解析结果映射为 Candidate 草稿后，学历缺失时用请求体显式选择的学历补齐。
 * 仍无法确定学历 → invalid_request_body（硬门槛无法判定，禁止臆测）；显式学历非法 → invalid_education。
 */
export function resolveRecommendCandidate({ seed, parsed, education }) {
  const candidate = buildCandidateFromParsed(seed, parsed);
  const override = typeof education === 'string' ? education.trim() : '';
  if (override) {
    if (!EDUCATION_LEVELS.includes(override)) {
      throw new CandidateStoreError('invalid_education', `非法学历：${override}`);
    }
    candidate.education = override;
  }
  if (!EDUCATION_LEVELS.includes(candidate.education)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      '未能从简历识别学历，请选择学历后再生成岗位推荐',
    );
  }
  return candidate;
}

// 硬门槛三项：与 scoreD1 同口径（学历层次 / 届别精确匹配 / 偏好城市包含）
function buildHardGateChecks(job, candidate) {
  const eduPass = EDUCATION_RANK[candidate.education] >= EDUCATION_RANK[job.educationRequired];
  const cohortPass = candidate.cohort === job.cohortRequired;
  const cityPass = candidate.preferredCities.includes(job.city);
  return [
    {
      key: 'education',
      label: '学历',
      passed: eduPass,
      detail: `岗位要求${job.educationRequired} · 简历${candidate.education}`,
    },
    {
      key: 'cohort',
      label: '届别',
      passed: cohortPass,
      detail: candidate.cohort
        ? `岗位面向${job.cohortRequired} · 简历${candidate.cohort}`
        : `岗位面向${job.cohortRequired} · 简历未识别届别`,
    },
    {
      key: 'city',
      label: '城市',
      passed: cityPass,
      detail: cityPass
        ? `偏好城市含${job.city}`
        : `岗位在${job.city} · 偏好城市${candidate.preferredCities.length > 0 ? `为${candidate.preferredCities.join('、')}` : '未识别'}`,
    },
  ];
}

// 简历原文引用：取命中词所在行的片段（围绕命中词截取，超长加省略号）；找不到返回 null
function findQuote(text, term) {
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    const index = line.indexOf(term);
    if (index < 0) continue;
    if (line.length <= RECOMMEND_QUOTE_MAX_LENGTH) return line;
    const start = Math.max(0, index - 20);
    const excerpt = line.slice(start, start + RECOMMEND_QUOTE_MAX_LENGTH);
    return `${start > 0 ? '…' : ''}${excerpt}…`;
  }
  return null;
}

/** 单岗位推荐：五维分数（D3/D5 用规则信号，不调用 LLM）+ 硬门槛明细 + 可解释的推荐语 */
export function buildRecommendItem({ job, candidate, parsedResume, resumeText }) {
  const parsedJob = parseJobProfile(job);
  const ruleBase = buildRuleBase({ job, candidate, parsedJob, parsedResume });
  // D3 规则信号以简历全文为语料：结构化档案不含职责原文，全文才能命中经历里的技能词
  const d3 = d3Heuristic(job, parsedJob, resumeText);
  const scores = {
    d1HardGate: ruleBase.d1.score,
    d2Skill: ruleBase.d2.score,
    d3Experience: d3.score,
    d4Quantitative: ruleBase.d4.score,
    d5RiskFit: ruleBase.d5Signal.score,
  };
  const dimensions = DIMENSION_ORDER.map((dimension) => ({
    dimension,
    score: scores[dimension],
    weight: DIMENSION_WEIGHT[dimension],
  }));
  const totalScore = computeTotal(dimensions);

  const checks = buildHardGateChecks(job, candidate);
  // 与 decide 的否决口径一致：学历或届别不满足即硬伤
  const hardGatePassed = checks[0].passed && checks[1].passed;

  const matchedRequired = parsedJob.requiredSkills.filter((skill) => candidate.skills.includes(skill));
  const missingRequired = parsedJob.requiredSkills.filter((skill) => !candidate.skills.includes(skill));
  const matchedPreferred = parsedJob.preferredSkills.filter((skill) => candidate.skills.includes(skill));

  const terms = [...parsedJob.requiredSkills, ...parsedJob.responsibilityPoints];
  const hitTerms = terms.filter((term) => resumeText.includes(term));
  const hits = hitTerms.slice(0, RECOMMEND_MAX_TERMS).map((term) => ({
    term,
    kind: parsedJob.requiredSkills.includes(term) ? 'skill' : 'duty',
    quote: findQuote(resumeText, term),
  }));

  const metrics = parsedResume.experiences.flatMap((exp) => exp.metrics);
  const magnitudeCount = metrics.filter((m) => /\d+(?:\.\d+)?\s*(?:%|‰|倍|个百分点|千|万|亿)/.test(m)).length;
  const riskTags = ruleBase.d5Signal.riskTags;

  const highlights = [];
  const gaps = [];
  const passedChecks = checks.filter((check) => check.passed);
  if (passedChecks.length === checks.length) {
    highlights.push(`硬门槛全部满足：${checks.map((check) => check.label).join(' / ')}`);
  } else {
    if (passedChecks.length > 0) {
      highlights.push(`硬门槛满足：${passedChecks.map((check) => check.label).join(' / ')}`);
    }
    for (const check of checks.filter((item) => !item.passed)) {
      gaps.push(`${check.label}不满足：${check.detail}`);
    }
  }
  if (parsedJob.requiredSkills.length > 0) {
    highlights.push(`必备技能覆盖 ${matchedRequired.length}/${parsedJob.requiredSkills.length}`);
    if (missingRequired.length > 0) gaps.push(`必备技能未覆盖：${missingRequired.join('、')}`);
  }
  if (matchedPreferred.length > 0) {
    highlights.push(`加分技能命中 ${matchedPreferred.length} 项：${matchedPreferred.join('、')}`);
  }
  if (hitTerms.length > 0) {
    highlights.push(`JD 关键词在简历中命中 ${hitTerms.length} 项：${hits.map((hit) => hit.term).join('、')}`);
  }
  if (metrics.length >= 3) {
    highlights.push(`量化成果 ${metrics.length} 条，其中带百分比/倍数的 ${magnitudeCount} 条`);
  } else {
    gaps.push('量化成果偏少：建议为每段经历补充带幅度的指标');
  }
  if (riskTags.length > 0) {
    gaps.push(`岗位风险线索：${riskTags.join('、')}`);
  }

  return {
    jobId: job.id,
    title: job.title,
    company: job.company,
    city: job.city,
    direction: job.direction,
    educationRequired: job.educationRequired,
    cohortRequired: job.cohortRequired,
    totalScore,
    tier: decide(totalScore, hardGatePassed ? '满足' : '硬伤'),
    hardGatePassed,
    checks,
    dimensions,
    skills: { matchedRequired, missingRequired, matchedPreferred },
    experience: { termCount: terms.length, hitCount: hitTerms.length, matchedTerms: hits },
    quantitative: { metricCount: metrics.length, magnitudeCount },
    risk: { score: ruleBase.d5Signal.score, tags: riskTags },
    highlights,
    gaps,
  };
}

/** 确定性排序：硬门槛通过者优先 → 总分降序 → jobId 字典序；输出带名次 */
export function rankRecommendations(items) {
  return [...items]
    .sort(
      (a, b) =>
        Number(b.hardGatePassed) - Number(a.hardGatePassed) ||
        b.totalScore - a.totalScore ||
        (a.jobId < b.jobId ? -1 : 1),
    )
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

/**
 * 全量岗位推荐。jobs 传入引擎可选岗位（种子岗），远程岗不进入本引擎（D1 隔离沿用）。
 */
export function buildRecommendation({ candidate, parsedResume, resumeText, jobs }) {
  const items = rankRecommendations(
    jobs.map((job) => buildRecommendItem({ job, candidate, parsedResume, resumeText })),
  );
  return {
    engineVersion: RECOMMEND_ENGINE_VERSION,
    candidate: {
      name: candidate.name,
      education: candidate.education,
      cohort: candidate.cohort,
      targetDirections: candidate.targetDirections,
      preferredCities: candidate.preferredCities,
      skillCount: candidate.skills.length,
      experienceCount: candidate.experiences.length,
    },
    jobCount: jobs.length,
    passedCount: items.filter((item) => item.hardGatePassed).length,
    items,
  };
}
