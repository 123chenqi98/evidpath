// 循岗 EvidPath · S14 简历确定性解析器（纯函数，无 IO、无随机、无时间依赖）
// 两条入口：
//   parseResumeFromJson(candidate) —— 结构化 JSON 档案（S2 行为保持不变）
//   parseResumeFromText(text)      —— PDF 提取文本
// S14 起 parseResumeFromText 分层解析：人造标签版式 → 真实章节启发式 → 词典兜底，
// 并为关键字段附带 confidence/evidence 证据与 meta.rawText，供前端做原文对照。
import { PARSER_VERSION } from './jobParser.js';
import { ACTION_VERBS, EDUCATION_LEVELS, SKILL_LEXICON } from './lexicons.js';
import {
  deriveCohort,
  extractContacts,
  inferCities,
  inferEducation,
  inferExperiences,
  inferName,
  inferSkills,
  inferTargetDirections,
  lowEvidence,
  normalizeText,
  splitSections,
} from './resumeSections.js';

// 简历解析器独立版本号（与 JD 的 PARSER_VERSION 解耦，规则变更时在此递增）
// S25：四缺陷修复（技能碎片/学历同义词/目标方向补漏/无日期经历兜底），v2 → v3
// S55：教育章节学制区间取结束年份推导届别，v3 → v4
export const RESUME_PARSER_VERSION = 'resume-parser/v4';

// 工具栈：复用技能词典在指定文本上命中，去重保序
function extractToolStack(text) {
  const tools = [];
  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((p) => text.includes(p))) tools.push(entry.canonical);
  }
  return tools;
}

// 动作词：在经历描述上按词典顺序命中
function extractActionWords(description) {
  return ACTION_VERBS.filter((verb) => description.includes(verb));
}

function stripNewlines(text) {
  return text.replace(/\s*\n\s*/g, '').trim();
}

// ---- 入口 A：结构化 JSON 档案（S2 输出结构与顺序保持不变，不追加 contacts/meta）----
export function parseResumeFromJson(candidate) {
  return {
    parserVersion: PARSER_VERSION,
    entry: 'json',
    basic: {
      name: candidate.name,
      education: candidate.education,
      cohort: candidate.cohort,
      targetDirections: [...candidate.targetDirections],
      preferredCities: [...candidate.preferredCities],
    },
    skills: [...candidate.skills],
    experiences: candidate.experiences.map((exp) => ({
      kind: exp.kind,
      name: exp.name,
      role: exp.role,
      period: exp.period,
      actionWords: extractActionWords(exp.description),
      metrics: [...exp.metrics],
      toolStack: extractToolStack(`${exp.description} ${exp.metrics.join(' ')}`),
    })),
  };
}

// ---- 入口 B：PDF 提取文本 ----
// 人造标签版式（与 scripts/generate-sample-pdf.js 对齐）：
//   姓名：李明 / 学历：本科 / 届别：2027 届
//   目标方向：A、B   偏好城市：A、B   技能清单：A、B
//   【类型】名称｜角色｜时间 / 职责：… / 量化指标：- … - …
function matchLabel(text, label) {
  const match = text.match(new RegExp(`${label}[：:]\\s*([^\\n]+)`));
  return match ? match[1].trim() : '';
}

function splitList(line) {
  return line
    .split(/[、,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseExperienceBlock(block) {
  const headerMatch = block.match(/【(.+?)】([\s\S]*?)[｜|]([\s\S]*?)[｜|]([^\n]+)/);
  const kind = headerMatch ? headerMatch[1].trim() : '';
  const name = headerMatch ? stripNewlines(headerMatch[2]) : '';
  const role = headerMatch ? stripNewlines(headerMatch[3]) : '';
  const period = headerMatch ? stripNewlines(headerMatch[4]) : '';

  const dutyMatch = block.match(/职责[：:]([\s\S]*?)(?=量化指标[：:]|$)/);
  const duty = dutyMatch ? stripNewlines(dutyMatch[1]) : '';

  // 指标由结构位置定义：量化指标区块内的每个条目都是指标，不依赖是否含数字
  const metricSectionMatch = block.match(/量化指标[：:]([\s\S]*?)(?=【|$)/);
  const metrics = metricSectionMatch
    ? stripNewlines(metricSectionMatch[1])
        .split(/\s*[-–]\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    kind,
    name,
    role,
    period,
    actionWords: extractActionWords(duty),
    metrics,
    toolStack: extractToolStack(`${duty} ${metrics.join(' ')}`),
  };
}

export function parseResumeFromText(text) {
  const normalized = normalizeText(text);
  const sections = splitSections(normalized);
  const contacts = extractContacts(normalized);

  // 基本字段：标签 → 章节启发式 → 词典兜底，全部带证据与置信度
  const nameResult = inferName(normalized, sections, contacts);
  const educationResult = inferEducation(normalized, sections);
  const cohortResult = deriveCohort(normalized, sections);
  const targetResult = inferTargetDirections(normalized, sections);
  const cityResult = inferCities(normalized, sections);

  // 人造标签经历块：样例 PDF 沿用 S2 精确解析，保证既有深比较断言零回归
  const legacyBlocks = normalized
    .split(/(?=【)/)
    .map((block) => block.trim())
    .filter((block) => /^【(?:实习|项目|竞赛|校园)】[^\n]+[｜|]/.test(block));
  const experiences =
    legacyBlocks.length > 0
      ? legacyBlocks.map(parseExperienceBlock)
      : inferExperiences(sections);

  // 技能：存在「技能清单：」标签块时只取标签块（避免全文补扫污染样例精确口径）；
  // 真实版式走章节原文技能名 + 全文词典补扫合并。
  const legacySkillSection = normalized.match(/技能清单[：:]([\s\S]*?)(?=【|$)/);
  let skills;
  let skillsEvidence;
  if (legacySkillSection) {
    skills = splitList(stripNewlines(legacySkillSection[1]));
    skillsEvidence = { confidence: 'high', evidence: legacySkillSection[0].trim() };
  } else {
    const skillResult = inferSkills(normalized, sections);
    skills = skillResult.values;
    skillsEvidence = { confidence: skillResult.confidence, evidence: skillResult.evidence };
  }

  return {
    parserVersion: RESUME_PARSER_VERSION,
    entry: 'pdf',
    basic: {
      name: nameResult.value,
      education: educationResult.value,
      cohort: cohortResult.value,
      targetDirections: targetResult.values,
      preferredCities: cityResult.values,
    },
    skills,
    experiences,
    contacts,
    documentSections: sections.filter((section) => section.title || section.body).map((section) => ({
      kind: section.sectionKey,
      title: section.title ?? (section.sectionKey === 'preamble' ? '个人信息' : '待归类原文'),
      body: section.body,
    })),
    meta: {
      rawText: normalized,
      fields: {
        name: { confidence: nameResult.confidence, evidence: nameResult.evidence },
        education: {
          confidence: educationResult.confidence,
          evidence: educationResult.evidence,
        },
        cohort: { confidence: cohortResult.confidence, evidence: cohortResult.evidence },
        targetDirections: {
          confidence: targetResult.confidence,
          evidence: targetResult.evidence,
        },
        preferredCities: {
          confidence: cityResult.confidence,
          evidence: cityResult.evidence,
        },
        skills: skillsEvidence,
      },
    },
  };
}

// 供测试与后续模块复用的空证据构造
export { lowEvidence };
