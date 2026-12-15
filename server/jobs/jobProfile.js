// S56 真实岗位画像派生：纯函数、零 IO、零时钟、零随机，node 环境可直接单测。
// 纪律：
// 1. 五个派生数组只从岗位原文关键词派生，原文没有的要求一律不写；
// 2. 无可派生内容时返回空数组，由引擎按「证据不足」显式降级，绝不补造默认值；
// 3. 技能/职责/要求/风险词典全部复用既有 parsers/lexicons.js，避免第二套口径。
import {
  DUTY_KEYWORDS,
  PREFERRED_CONTEXT_KEYWORDS,
  REQUIREMENT_KEYWORDS,
  RISK_LEXICON,
  SKILL_LEXICON,
} from '../parsers/lexicons.js';

export const JOB_PROFILE_VERSION = 'job-profile/v1';

/** 分句分隔符：覆盖句子与并列短句，切出的每段都是原文真实子串 */
const CLAUSE_SPLIT = /[，,、；;。\n]/;

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function splitClauses(text) {
  return asText(text)
    .split(CLAUSE_SPLIT)
    .map((clause) => clause.trim())
    .filter(Boolean);
}

function includesAny(text, keywords) {
  return keywords.some((keyword) => text.includes(keyword));
}

/** 字段名兼容远程原始命名（job_title/recruit_type）与内部命名 */
function pick(fields, ...names) {
  for (const name of names) {
    const value = asText(fields?.[name]);
    if (value) return value;
  }
  return '';
}

/**
 * 从真实岗位原始字段派生五个画像数组。
 * @param {object} fields title/degree/target/city/recruit_type/industry/company_nature/note/deadline
 * @returns {{requiredSkills:string[],preferredSkills:string[],responsibilitySummary:string[],requirementSummary:string[],riskClues:Array<{keyword:string,label:string,evidence:string}>}}
 */
export function deriveJobProfile(fields = {}) {
  const title = pick(fields, 'title', 'job_title');
  const degree = pick(fields, 'degree');
  const target = pick(fields, 'target');
  const recruitType = pick(fields, 'recruit_type', 'recruitType');
  const industry = pick(fields, 'industry');
  const note = pick(fields, 'note');
  const deadline = pick(fields, 'deadline');

  // ---- 技能：标题与行业里出现的技能词归必备；仅备注命中时按所在分句的加分语境归类 ----
  const titleCorpus = [title, industry].filter(Boolean).join(' ');
  const noteClauses = splitClauses(note);
  const requiredSkills = [];
  const preferredSkills = [];
  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((pattern) => titleCorpus.includes(pattern))) {
      requiredSkills.push(entry.canonical);
      continue;
    }
    const clause = noteClauses.find((item) =>
      entry.patterns.some((pattern) => item.includes(pattern)),
    );
    if (!clause) continue;
    if (includesAny(clause, PREFERRED_CONTEXT_KEYWORDS)) preferredSkills.push(entry.canonical);
    else requiredSkills.push(entry.canonical);
  }

  // ---- 职责：只收备注里命中职责动词的分句原文 ----
  const responsibilitySummary = noteClauses.filter((clause) =>
    includesAny(clause, DUTY_KEYWORDS),
  );

  // ---- 要求：结构化字段原值 + 备注里命中要求线索的分句原文 ----
  const requirementSummary = [];
  if (degree) requirementSummary.push(`学历：${degree}`);
  if (target) requirementSummary.push(`届别：${target}`);
  if (recruitType) requirementSummary.push(`招聘类型：${recruitType}`);
  for (const clause of noteClauses) {
    if (includesAny(clause, REQUIREMENT_KEYWORDS)) requirementSummary.push(clause);
  }

  // ---- 风险：标题/备注命中风险词典；截止时间缺失作为独立风险线索如实标注 ----
  const riskCorpus = [title, note].filter(Boolean).join('；');
  const riskClues = [];
  for (const rule of RISK_LEXICON) {
    if (!riskCorpus.includes(rule.keyword)) continue;
    const evidence = splitClauses(riskCorpus).find((clause) => clause.includes(rule.keyword));
    riskClues.push({ keyword: rule.keyword, label: rule.label, evidence: evidence ?? '' });
  }
  if (!deadline) {
    riskClues.push({ keyword: '截止时间', label: '投递截止未注明', evidence: '' });
  }

  return {
    requiredSkills,
    preferredSkills,
    responsibilitySummary,
    requirementSummary,
    riskClues,
  };
}

/**
 * 证据充分度判定：只有基础字段（公司/岗位名/学历/届别/城市/招聘类型）时判为 insufficient，
 * 引擎据此显式降级，不把「没有要求」当作「满足要求」。
 */
export function summarizeProfileEvidence(profile) {
  const missing = [];
  if (!profile || profile.requiredSkills.length === 0) missing.push('技能要求');
  if (!profile || profile.responsibilitySummary.length === 0) missing.push('职责描述');
  return {
    status: missing.length === 0 ? 'sufficient' : 'insufficient',
    missing,
  };
}
