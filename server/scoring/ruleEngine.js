// 循岗 EvidPath · S3 确定性规则层（纯函数、零 IO、零随机）
// 职责：D1 硬门槛 / D2 技能覆盖 / D4 量化强度的全部判定，以及 D3/D5 的启发信号；
// 同输入输出必须逐字节一致（由 Vitest 锁死）。
import {
  DIMENSION_ORDER,
  DIMENSION_WEIGHT,
  ENGINE_VERSION,
} from './scoringConstants.js';

export { ENGINE_VERSION };

// 学历层次有序表，门槛比较按序号
const EDUCATION_RANK = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

// 在原文中找包含关键词的第一个整句，找不到回退首个整句
function findSentence(rawText, keyword) {
  const sentences = rawText
    .split(/[。；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.find((s) => keyword && s.includes(keyword)) ?? sentences[0] ?? rawText;
}

// 候选人事实语料：结构化字段还原为可检索文本，证据校验统一以此为准
export function buildCandidateCorpus(candidate) {
  // 学历/届别/偏好城市三项硬门槛字段相邻排列，便于 D1 证据作为连续子串引用
  const lines = [
    `姓名：${candidate.name}`,
    `学历：${candidate.education}`,
    `届别：${candidate.cohort}`,
    `偏好城市：${candidate.preferredCities.join('、')}`,
    `目标方向：${candidate.targetDirections.join('、')}`,
    `技能清单：${candidate.skills.join('、')}`,
  ];
  for (const exp of candidate.experiences) {
    lines.push(
      `【${exp.kind}】${exp.name}｜${exp.role}｜${exp.period}`,
      `职责：${exp.description}`,
      ...exp.metrics.map((m) => `量化指标：${m}`),
    );
  }
  return lines.join('\n');
}

function baseDimension(dimension, layer, rationale) {
  return {
    dimension,
    weight: DIMENSION_WEIGHT[dimension],
    layer,
    rationale,
    deductions: [],
  };
}

// ---- D1 硬门槛：学历 40% + 届别 30% + 城市 30% ----
export function scoreD1(job, candidate) {
  const eduPass = EDUCATION_RANK[candidate.education] >= EDUCATION_RANK[job.educationRequired];
  const cohortPass = candidate.cohort === job.cohortRequired;
  const cityPass = candidate.preferredCities.includes(job.city);

  const score = (eduPass ? 40 : 0) + (cohortPass ? 30 : 0) + (cityPass ? 30 : 0);
  const verdict = !eduPass || !cohortPass ? '硬伤' : cityPass ? '满足' : '部分满足';

  const deductions = [];
  if (!eduPass) deductions.push(`学历 ${candidate.education} 低于岗位门槛 ${job.educationRequired}`);
  if (!cohortPass) deductions.push(`届别 ${candidate.cohort} 与要求 ${job.cohortRequired} 不一致`);
  if (!cityPass) deductions.push(`偏好城市不含岗位城市 ${job.city}`);

  return {
    ...baseDimension('d1HardGate', 'rule', '纯规则：学历层次比较（40）+ 届别精确匹配（30）+ 偏好城市包含（30）。'),
    score,
    verdict,
    jdQuote: findSentence(job.jdRawText, job.educationRequired),
    // 与 buildCandidateCorpus 的分行格式保持一致，保证证据是语料真实子串
    candidateQuote: [
      `学历：${candidate.education}`,
      `届别：${candidate.cohort}`,
      `偏好城市：${candidate.preferredCities.join('、')}`,
    ].join('\n'),
    deductions,
  };
}

// ---- D2 技能覆盖：必备覆盖率 85% + 加分覆盖率 15% ----
export function scoreD2(job, parsedJob, candidate) {
  const required = parsedJob.requiredSkills;
  const matchedRequired = required.filter((skill) => candidate.skills.includes(skill));
  const missingRequired = required.filter((skill) => !candidate.skills.includes(skill));
  const requiredRatio = required.length === 0 ? 1 : matchedRequired.length / required.length;

  const preferred = parsedJob.preferredSkills;
  const matchedPreferred = preferred.filter((skill) => candidate.skills.includes(skill));
  const preferredRatio = preferred.length === 0 ? 1 : matchedPreferred.length / preferred.length;

  const score = Math.round(requiredRatio * 85 + preferredRatio * 15);
  const verdict = requiredRatio === 0 ? '缺失' : score >= 85 ? '满足' : '部分满足';

  const deductions = [];
  if (missingRequired.length > 0) {
    deductions.push(`必备技能未覆盖：${missingRequired.join('、')}`);
  }

  return {
    ...baseDimension('d2Skill', 'rule', '规则词集交集：必备技能覆盖率 ×85% + 加分技能覆盖率 ×15%，满分 100。'),
    score,
    verdict,
    jdQuote: findSentence(job.jdRawText, required[0] ?? '要求'),
    candidateQuote: `技能清单：${candidate.skills.join('、')}`,
    deductions,
  };
}

// ---- D4 量化成果强度：指标数 + 幅度 + 动作词的确定性启发式 ----
const MAGNITUDE_PATTERN = /\d+(?:\.\d+)?\s*(?:%|‰|倍|个百分点|千|万|亿)/;

export function scoreD4(job, parsedResume) {
  const metrics = parsedResume.experiences.flatMap((exp) => exp.metrics);
  const actionWords = parsedResume.experiences.flatMap((exp) => exp.actionWords);
  const magnitudeHits = metrics.filter((m) => MAGNITUDE_PATTERN.test(m)).length;

  const score = Math.min(
    100,
    40 + Math.min(metrics.length, 10) * 3 + Math.min(magnitudeHits, 8) * 3 + Math.min(actionWords.length, 10) * 2,
  );
  const verdict = score >= 80 ? '满足' : score >= 60 ? '部分满足' : '缺失';

  const deductions = [];
  if (magnitudeHits === 0) deductions.push('未发现带百分比/倍数/量级的幅度型指标');
  if (metrics.length < 3) deductions.push('量化指标总量偏少，成果证据单薄');

  return {
    dimension: 'd4Quantitative',
    weight: DIMENSION_WEIGHT.d4Quantitative,
    layer: 'hybrid',
    rationale: '规则启发式：基础分 40 + 指标数量（上限 30）+ 幅度型指标（上限 24）+ 业务动作词密度（上限 20），封顶 100。',
    score,
    verdict,
    jdQuote: findSentence(job.jdRawText, '要求'),
    candidateQuote: metrics[0] ?? '简历未提供量化指标',
    deductions,
  };
}

// ---- D3 启发信号：岗位要点词与简历语料的重合度，供 LLM 提示词与 fixture 叙事参考 ----
export function d3Heuristic(job, parsedJob, candidateCorpus) {
  const terms = [...parsedJob.requiredSkills, ...parsedJob.responsibilityPoints];
  const matched = terms.filter((term) => candidateCorpus.includes(term));
  const ratio = terms.length === 0 ? 0 : matched.length / terms.length;
  return {
    score: Math.round(ratio * 100),
    matchedTerms: matched.slice(0, 6),
  };
}

// ---- D5 规则底座：S2 风险线索每条扣 10 分，保底 40 ----
export function d5RuleBase(parsedJob) {
  const clues = parsedJob.riskClues;
  const score = Math.max(40, 100 - clues.length * 10);
  return {
    score,
    riskTags: clues.map((clue) => clue.label),
    clues,
  };
}

// ---- 加权汇总 ----
export function computeTotal(dimensions) {
  const total = dimensions.reduce((sum, d) => sum + d.score * d.weight, 0);
  return Math.round(total);
}

// ---- 决策档位：D1 硬伤一票否决，其余按总分分档 ----
export function decide(totalScore, d1Verdict) {
  if (d1Verdict === '硬伤') return '不建议';
  if (totalScore >= 82) return '冲刺';
  if (totalScore >= 65) return '匹配';
  if (totalScore >= 50) return '保底';
  return '不建议';
}

// 一次性产出规则层全部结果（D1/D2/D4 完整维度卡 + D3/D5 信号）
export function buildRuleBase({ job, candidate, parsedJob, parsedResume }) {
  const corpus = buildCandidateCorpus(candidate);
  const d1 = scoreD1(job, candidate);
  const d2 = scoreD2(job, parsedJob, candidate);
  const d4 = scoreD4(job, parsedResume);
  const d3Signal = d3Heuristic(job, parsedJob, corpus);
  const d5Signal = d5RuleBase(parsedJob);
  return { d1, d2, d4, d3Signal, d5Signal, candidateCorpus: corpus };
}

export { DIMENSION_ORDER };
