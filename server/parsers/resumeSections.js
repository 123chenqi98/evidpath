// 循岗 EvidPath · S14 真实版式简历解析纯函数模块
// 本模块只做确定性文本规则：不 import 任何 IO/DOM/网络模块，不使用 Date/Math.random，
// 同输入必同输出，可在 node 环境直接 import 单测。
// 分层口径：标签格式 → 章节启发式 → 词典兜底；识别不了一律 null/空数组 + low，禁止编造。
import {
  ACTION_VERBS,
  CITY_DICTIONARY,
  CITY_PREFERENCE_LABELS,
  COHORT_LABELS,
  EDUCATION_LABELS,
  EDUCATION_LEVELS,
  EMAIL_PATTERN,
  GRADUATION_DATE_PATTERN,
  NAME_LABELS,
  PERIOD_PATTERN,
  PHONE_PATTERN,
  RESUME_SECTION_RULES,
  SECTION_KIND_MAP,
  SKILL_LEXICON,
  TARGET_DIRECTION_LABELS,
} from './lexicons.js';

// 低置信度空证据的统一构造，保证字段形状稳定
export function lowEvidence() {
  return { confidence: 'low', evidence: null };
}

// 统一换行口径：pdfjs 提取文本可能带 \r，解析前移除
export function normalizeText(text) {
  return String(text ?? '').replace(/\r/g, '');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 章节标题按长度降序展开，匹配时最长标题优先（避免「技能」抢先命中「技能清单」）
const FLAT_SECTION_TITLES = RESUME_SECTION_RULES.flatMap((rule) =>
  rule.titles.map((title) => ({ key: rule.key, title })),
).sort((a, b) => b.title.length - a.title.length);

const HEADING_WRAP_PATTERN = /^[【《\[\s■◆●★▶·•\-—]+/;
const HEADING_TAIL_PATTERN = /[】》\]\s:：]+$/;
const HAN_RUN_PATTERN = /[\u4e00-\u9fa5]+/g;

// 去除章节标题行常见的包裹符号与首尾冒号
function stripHeading(line) {
  return line.replace(HEADING_WRAP_PATTERN, '').replace(HEADING_TAIL_PATTERN, '').trim();
}

// 识别单行是否为章节标题；仅接受「整行等于标题」或「标题后紧跟冒号带出内联正文」
function matchHeading(line) {
  const stripped = stripHeading(line);
  if (!stripped) return null;
  for (const { key, title } of FLAT_SECTION_TITLES) {
    if (stripped === title) return { key, title, rest: '' };
    if (stripped.startsWith(title)) {
      const boundary = stripped.slice(title.length);
      const colonMatch = boundary.match(/^[：:]\s*(.+)$/);
      if (colonMatch) return { key, title, rest: colonMatch[1].trim() };
    }
  }
  return null;
}

/**
 * 章节切分：输入整段文本，输出 { sectionKey, title, body }[]。
 * 未命中任何标题时回退为「全文单段」（key=full），不抛错、不返回空结构。
 * 首个章节标题之前的行收进 preamble 段，供姓名等首部启发式使用。
 */
export function splitSections(text) {
  const normalized = normalizeText(text);
  const lines = normalized.split('\n');
  const sections = [];
  const preambleLines = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = matchHeading(line);
    if (heading) {
      current = {
        sectionKey: heading.key,
        title: heading.title,
        bodyLines: heading.rest ? [heading.rest] : [],
      };
      sections.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  if (sections.length === 0) {
    return [{ sectionKey: 'full', title: null, body: normalized.trim() }];
  }

  const result = [];
  if (preambleLines.length > 0) {
    result.push({ sectionKey: 'preamble', title: null, body: preambleLines.join('\n').trim() });
  }
  for (const section of sections) {
    result.push({
      sectionKey: section.sectionKey,
      title: section.title,
      body: section.bodyLines.join('\n').trim(),
    });
  }
  return result;
}

// 联系方式：先于章节逻辑在全文提取，未命中给 null（不编造）
export function extractContacts(text) {
  const normalized = normalizeText(text);
  const phoneMatch = normalized.match(PHONE_PATTERN);
  const emailMatch = normalized.match(EMAIL_PATTERN);
  return {
    phone: phoneMatch ? phoneMatch[0] : null,
    email: emailMatch ? emailMatch[0] : null,
  };
}

// 标签行匹配：label：value（兼容中英文冒号），返回原始片段作为证据
export function matchLabelLine(text, labels) {
  const normalized = normalizeText(text);
  for (const label of labels) {
    const regex = new RegExp(`${escapeRegExp(label)}\\s*[：:]\\s*([^\\n]+)`);
    const match = normalized.match(regex);
    if (match) {
      return { label, raw: match[1].trim(), evidence: match[0].trim() };
    }
  }
  return null;
}

// 列表切分：默认顿号/逗号；withSlash 时额外按斜杠切分，去空保序
export function splitListValues(raw, { withSlash = false } = {}) {
  const pattern = withSlash ? /[、,，/]/ : /[、,，]/;
  return String(raw ?? '')
    .split(pattern)
    .map((item) => item.trim())
    .filter(Boolean);
}

function isEducationWord(value) {
  return EDUCATION_LEVELS.includes(value);
}

function isHeadingTitle(value) {
  return FLAT_SECTION_TITLES.some((item) => item.title === value);
}

// 纯汉字名判定：2–4 个连续汉字、不含数字标点，且不属于学历词/章节标题/届别语境
function isPureHanName(value) {
  return (
    /^[\u4e00-\u9fa5]{2,4}$/.test(value) &&
    !isEducationWord(value) &&
    !isHeadingTitle(value)
  );
}

/**
 * 姓名启发式：
 * ① 姓名：xxx 标签精确命中 → high；
 * ② 个人信息区/全文首部纯 2–4 汉字行（排除含联系方式、章节标题、学历、届别的行）→ medium；
 * ③ 联系方式同行的前导汉字串（紧凑单行版式）→ medium；
 * 都不命中 → null + low，禁止用文件名或占位词填充。
 */
export function inferName(text, sections, contacts) {
  const normalized = normalizeText(text);

  const label = matchLabelLine(normalized, NAME_LABELS);
  if (label) {
    const value = label.raw.split(/\s+/)[0].trim();
    if (value) return { value, confidence: 'high', evidence: label.evidence };
  }

  const profileBody = sections.find((s) => sectionKey(s) === 'profile')?.body ?? '';
  const preambleBody = sections.find((s) => sectionKey(s) === 'preamble')?.body ?? '';
  const headLines = normalized.split('\n').slice(0, 12);
  const candidateLines = [
    ...preambleBody.split('\n'),
    ...profileBody.split('\n'),
    ...headLines,
  ]
    .map((line) => line.trim())
    .filter(Boolean);

  const containsContact = (line) =>
    (contacts.phone && line.includes(contacts.phone)) ||
    (contacts.email && line.includes(contacts.email));

  // Pass A：整行即纯汉字名，且不含联系方式/届别
  for (const line of candidateLines) {
    if (line.includes('届') || containsContact(line)) continue;
    const compact = line.replace(/\s+/g, '');
    if (isPureHanName(compact)) {
      return { value: compact, confidence: 'medium', evidence: compact };
    }
  }

  // Pass B：联系方式同行，剥离手机/邮箱后取前导汉字串
  for (const line of candidateLines) {
    if (!containsContact(line)) continue;
    let rest = line;
    if (contacts.phone) rest = rest.split(contacts.phone).join(' ');
    if (contacts.email) rest = rest.split(contacts.email).join(' ');
    const hanRuns = rest.match(HAN_RUN_PATTERN) ?? [];
    const candidate = hanRuns.find((run) => /^[\u4e00-\u9fa5]{2,4}$/.test(run) && !isEducationWord(run));
    if (candidate) {
      return { value: candidate, confidence: 'medium', evidence: candidate };
    }
  }

  return { value: null, ...lowEvidence() };
}

// 章节 key 取值容错（preamble/full 等无标题段也能安全读取）
function sectionKey(section) {
  return section.sectionKey;
}

/**
 * 学历：教育章节内命中 → high；全文首次命中 → medium；未命中 → null + low。
 */
export function inferEducation(text, sections) {
  const normalized = normalizeText(text);
  const educationSection = sections.find((s) => sectionKey(s) === 'education');
  if (educationSection) {
    const hit = EDUCATION_LEVELS.find((level) => educationSection.body.includes(level));
    if (hit) return { value: hit, confidence: 'high', evidence: hit };
  }
  const fullHit = EDUCATION_LEVELS.find((level) => normalized.includes(level));
  if (fullHit) return { value: fullHit, confidence: 'medium', evidence: fullHit };
  return { value: null, ...lowEvidence() };
}

/**
 * 届别：
 * ① 显式「2027 届」→ high，输出统一为「YYYY 届」；
 * ② 「毕业时间 2027.06 / 2027-06 / 2027 年 6 月」推导 → medium；
 * ③ 教育章节内裸日期推导 → medium；都不命中 → null + low。
 */
export function deriveCohort(text, sections) {
  const normalized = normalizeText(text);

  const explicit = normalized.match(/(20\d{2})\s*届/);
  if (explicit) {
    return {
      value: `${explicit[1]} 届`,
      confidence: 'high',
      evidence: explicit[0].trim(),
    };
  }

  const graduation = normalized.match(GRADUATION_DATE_PATTERN);
  if (graduation) {
    return {
      value: `${graduation[1]} 届`,
      confidence: 'medium',
      evidence: graduation[0].trim(),
    };
  }

  const educationSection = sections.find((s) => sectionKey(s) === 'education');
  if (educationSection) {
    const bareDate = educationSection.body.match(/(20\d{2})\s*[.\-/年]\s*\d{1,2}/);
    if (bareDate) {
      const yearMatch = bareDate[0].match(/20\d{2}/);
      if (yearMatch) {
        return {
          value: `${yearMatch[0]} 届`,
          confidence: 'medium',
          evidence: bareDate[0].trim(),
        };
      }
    }
  }

  return { value: null, ...lowEvidence() };
}

/**
 * 目标方向：仅认标签（目标方向/求职意向/意向岗位/求职目标），无标签回退空数组，不臆测。
 */
export function inferTargetDirections(text) {
  const normalized = normalizeText(text);
  const label = matchLabelLine(normalized, TARGET_DIRECTION_LABELS);
  if (!label) return { values: [], ...lowEvidence() };
  const values = splitListValues(label.raw, { withSlash: true });
  return { values, confidence: 'high', evidence: label.evidence };
}

/**
 * 偏好城市：标签切分 + 个人信息区城市词典命中，去重保序。
 */
export function inferCities(text, sections) {
  const normalized = normalizeText(text);
  const order = [];
  let evidence = null;

  const label = matchLabelLine(normalized, CITY_PREFERENCE_LABELS);
  if (label) {
    evidence = label.evidence;
    for (const token of splitListValues(label.raw, { withSlash: true })) {
      if (!order.includes(token)) order.push(token);
    }
  }

  const profileSection = sections.find((s) => sectionKey(s) === 'profile');
  const corpus = profileSection ? profileSection.body : normalized;
  for (const city of CITY_DICTIONARY) {
    if (corpus.includes(city) && !order.includes(city)) order.push(city);
  }

  if (order.length === 0) return { values: [], ...lowEvidence() };
  if (!evidence) evidence = order[0];
  return { values: order, confidence: label ? 'high' : 'medium', evidence };
}

// 工具栈：复用技能词典在指定语料上命中 canonical，去重保序
function extractToolStack(corpus) {
  const tools = [];
  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((pattern) => corpus.includes(pattern)) && !tools.includes(entry.canonical)) {
      tools.push(entry.canonical);
    }
  }
  return tools;
}

/**
 * 技能：
 * ① 技能章节按分隔符切出的原文技能名原样保留（不局限于技能词典）；
 * ② 再用 SKILL_LEXICON 在全文补扫合并；去重保序；空章节回退全文词典命中。
 */
export function inferSkills(text, sections) {
  const normalized = normalizeText(text);
  const skillBodies = sections
    .filter((s) => sectionKey(s) === 'skill')
    .map((s) => s.body)
    .filter(Boolean);

  const order = [];
  let evidence = null;
  let confidence = 'low';

  if (skillBodies.length > 0) {
    const body = skillBodies.join('\n');
    evidence = body;
    confidence = 'high';
    // 含显式分隔符时不按空格切分，保护「Power BI」等带空格技能名；否则回退空白切分
    const splitter = /[、,，/；;]/.test(body) ? /[、,，/；;\n]+/ : /[\s\n]+/;
    const tokens = body
      .split(splitter)
      .map((token) => token.trim())
      .filter((token) => token && !/^[\d.%]+$/.test(token));
    for (const token of tokens) {
      if (!order.includes(token)) order.push(token);
    }
  }

  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((pattern) => normalized.includes(pattern))) {
      if (!order.includes(entry.canonical)) order.push(entry.canonical);
    }
  }

  if (order.length === 0) return { values: [], ...lowEvidence() };
  if (!evidence) {
    evidence = order[0];
    confidence = 'medium';
  }
  return { values: order, confidence, evidence };
}

// 经历条目头解析：名称｜角色，或 名称 职位：角色
function splitHeader(headerRest) {
  if (/[｜|]/.test(headerRest)) {
    const parts = headerRest.split(/[｜|]/).map((part) => part.trim()).filter(Boolean);
    return { name: parts[0] ?? '', role: parts[1] ?? '' };
  }
  const roleMatch = headerRest.match(/^(.+?)\s*职位[：:]\s*(.+)$/);
  if (roleMatch) return { name: roleMatch[1].trim(), role: roleMatch[2].trim() };
  return { name: headerRest, role: '' };
}

/**
 * 经历：在实习/工作/项目/校园章节内按日期区间标题行切条目。
 * kind 取自章节类型；period 为日期原文；含数字的职责行进 metrics；
 * actionWords/toolStack 复用既有词典，ParsedExperience 字段形状保持不变。
 */
export function inferExperiences(sections) {
  const experiences = [];

  for (const section of sections) {
    const kind = SECTION_KIND_MAP[section.sectionKey];
    if (!kind) continue;

    const lines = section.body.split('\n').map((line) => line.trim()).filter(Boolean);
    const entries = [];
    let current = null;
    for (const line of lines) {
      if (PERIOD_PATTERN.test(line)) {
        current = { header: line, bodyLines: [] };
        entries.push(current);
      } else if (current) {
        current.bodyLines.push(line);
      }
    }

    for (const entry of entries) {
      const periodMatch = entry.header.match(PERIOD_PATTERN);
      const period = periodMatch ? periodMatch[0].trim() : '';
      const headerRest = entry.header
        .replace(period, ' ')
        .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
        .trim();
      const { name, role } = splitHeader(headerRest);

      const duty = entry.bodyLines.join('\n');
      const metrics = entry.bodyLines
        .filter((line) => /\d/.test(line))
        .map((line) => line.replace(/^[-•·*\s]+/, '').trim())
        .filter(Boolean);
      const actionWords = ACTION_VERBS.filter((verb) => duty.includes(verb));
      const toolStack = extractToolStack(`${duty} ${metrics.join(' ')}`);

      experiences.push({ kind, name, role, period, actionWords, metrics, toolStack });
    }
  }

  return experiences;
}

// 标签词典再导出：便于解析器与测试复用同一口径
export { COHORT_LABELS, EDUCATION_LABELS };
