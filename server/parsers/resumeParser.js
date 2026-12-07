// 循岗 EvidPath · S2 简历确定性解析器（纯函数，无 IO、无随机、无时间依赖）
// 两条入口共用同一套规则：
//   parseResumeFromJson(candidate) —— 结构化 JSON 档案
//   parseResumeFromText(text)      —— PDF 提取文本（样例 PDF 与 JSON 同构生成）
import { PARSER_VERSION } from './jobParser.js';
import { ACTION_VERBS, EDUCATION_LEVELS, SKILL_LEXICON } from './lexicons.js';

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

// ---- 入口 A：结构化 JSON 档案 ----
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
// 文本约定（与 scripts/generate-sample-pdf.js 对齐）：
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
  const normalized = text.replace(/\r/g, '');
  const name = matchLabel(normalized, '姓名') || null;
  const education = EDUCATION_LEVELS.find((level) => normalized.includes(level)) ?? null;
  const cohortMatch = normalized.match(/(20\d{2})\s*届/);
  const cohort = cohortMatch ? `${cohortMatch[1]} 届` : null;
  const targetDirections = splitList(matchLabel(normalized, '目标方向'));
  const preferredCities = splitList(matchLabel(normalized, '偏好城市'));
  // 技能清单可能因 PDF 自动换行跨多行，按区块截取到首个经历标记为止
  const skillSection = normalized.match(/技能清单[：:]([\s\S]*?)(?=【|$)/);
  const skills = skillSection ? splitList(stripNewlines(skillSection[1])) : [];

  const blocks = normalized
    .split(/(?=【)/)
    .map((b) => b.trim())
    .filter((b) => b.startsWith('【'));
  const experiences = blocks.map(parseExperienceBlock);

  return {
    parserVersion: PARSER_VERSION,
    entry: 'pdf',
    basic: { name, education, cohort, targetDirections, preferredCities },
    skills,
    experiences,
  };
}
