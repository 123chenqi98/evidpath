// 循岗 EvidPath · S2 JD 确定性解析器（纯函数，无 IO、无随机、无时间依赖）
// 同一条 JD 调用任意次，输出必须深度一致（由 Vitest 可复现性断言守护）。
import {
  CITY_DICTIONARY,
  COHORT_PATTERN,
  DUTY_KEYWORDS,
  EDUCATION_LEVELS,
  PREFERRED_CONTEXT_KEYWORDS,
  REQUIREMENT_KEYWORDS,
  RISK_LEXICON,
  SKILL_LEXICON,
} from './lexicons.js';

export const PARSER_VERSION = 'deterministic-parser/v1';

// 按句号/分号切句，过滤空串
export function splitSentences(text) {
  return text
    .split(/[。；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function includesAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

// 硬门槛：学历 / 届别只扫 JD 原文；城市扫描「公司名 + 原文」
function extractHardGates(rawText, company) {
  const education = EDUCATION_LEVELS.find((level) => rawText.includes(level)) ?? null;
  const cohortMatch = rawText.match(COHORT_PATTERN);
  const cohort = cohortMatch ? `${cohortMatch[1]} 届` : null;
  const cityCorpus = `${company ?? ''} ${rawText}`;
  const city = CITY_DICTIONARY.find((c) => cityCorpus.includes(c)) ?? null;
  return { education, cohort, city };
}

// 职责/要求要点：要求句判定优先，未命中任一规则的句子不收录
function extractPoints(sentences) {
  const responsibilityPoints = [];
  const requirementPoints = [];
  for (const sentence of sentences) {
    if (includesAny(sentence, REQUIREMENT_KEYWORDS)) {
      requirementPoints.push(sentence);
    } else if (includesAny(sentence, DUTY_KEYWORDS)) {
      responsibilityPoints.push(sentence);
    }
  }
  return { responsibilityPoints, requirementPoints };
}

// 技能词集：先把句子细拆到逗号分句，仅当技能命中的分句自身含
// 「优先/加分/更佳」时才计入加分语境；同一技能在任意非加分分句出现即从严归 required。
// 按分句出现顺序、词典顺序命中，去重保序，保证确定性。
function extractSkills(sentences) {
  const requiredSet = new Set();
  const preferredSet = new Set();
  const order = [];
  for (const sentence of sentences) {
    const clauses = sentence.split(/[，,、]/).map((c) => c.trim()).filter(Boolean);
    for (const clause of clauses) {
      const isPreferredContext = includesAny(clause, PREFERRED_CONTEXT_KEYWORDS);
      for (const entry of SKILL_LEXICON) {
        const hit = entry.patterns.some((p) => clause.includes(p));
        if (!hit) continue;
        if (!requiredSet.has(entry.canonical) && !preferredSet.has(entry.canonical)) {
          order.push(entry.canonical);
        }
        if (isPreferredContext) preferredSet.add(entry.canonical);
        else requiredSet.add(entry.canonical);
      }
    }
  }
  const requiredSkills = [];
  const preferredSkills = [];
  for (const canonical of order) {
    if (requiredSet.has(canonical)) requiredSkills.push(canonical);
    else preferredSkills.push(canonical);
  }
  return { requiredSkills, preferredSkills };
}

// 风险线索：词典命中即收录，evidence 为包含命中词的整句原文片段
function extractRiskClues(sentences) {
  const clues = [];
  for (const rule of RISK_LEXICON) {
    const evidence = sentences.find((s) => s.includes(rule.keyword));
    if (evidence) {
      clues.push({ keyword: rule.keyword, label: rule.label, evidence });
    }
  }
  return clues;
}

// 文本核心：只依赖 JD 原文字符串，便于单测做可复现性断言
export function parseJobFromText(rawText) {
  const sentences = splitSentences(rawText);
  const { responsibilityPoints, requirementPoints } = extractPoints(sentences);
  const { requiredSkills, preferredSkills } = extractSkills(sentences);
  const riskClues = extractRiskClues(sentences);
  return {
    hardGates: extractHardGates(rawText, ''),
    responsibilityPoints,
    requirementPoints,
    requiredSkills,
    preferredSkills,
    riskClues,
  };
}

// 岗位记录入口：在文本解析结果上补齐 jobId、解析器版本与城市（城市语料含公司名）
export function parseJobProfile(job) {
  const sentences = splitSentences(job.jdRawText);
  const { responsibilityPoints, requirementPoints } = extractPoints(sentences);
  const { requiredSkills, preferredSkills } = extractSkills(sentences);
  const riskClues = extractRiskClues(sentences);
  return {
    jobId: job.id,
    parserVersion: PARSER_VERSION,
    hardGates: extractHardGates(job.jdRawText, job.company),
    responsibilityPoints,
    requirementPoints,
    requiredSkills,
    preferredSkills,
    riskClues,
  };
}
