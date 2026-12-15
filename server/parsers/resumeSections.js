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
  EDUCATION_SYNONYMS,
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
  const stripped = stripHeading(line).replace(/^\d{1,2}[.、．)]\s*/, '');
  if (!stripped) return null;
  // 浏览器导出的 PDF 有时把「人」「目」映射为康熙部首；匹配时归一，正文仍保留原文。
  const normalizedHeading = stripped.normalize('NFKC').toLowerCase();
  for (const { key, title } of FLAT_SECTION_TITLES) {
    if (normalizedHeading === title.toLowerCase()) return { key, title: stripped, rest: '' };
    if (normalizedHeading.startsWith(title.toLowerCase())) {
      const boundary = stripped.slice(title.length);
      const colonMatch = boundary.match(/^[：:]\s*(.+)$/);
      if (colonMatch) return { key, title, rest: colonMatch[1].trim() };
    }
  }
  // 明确包裹的自定义小标题；老版「【类型】组织名」不是仅有标题的一行。
  const custom = line.match(/^\s*[【[]([^】\]\n：:]{2,24})[】\]]\s*$/);
  return custom ? { key: 'custom', title: custom[1].trim(), rest: '' } : null;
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
 * S25 学历命中：在指定语料中先扫同义词（EDUCATION_SYNONYMS 长 key 优先），再扫四值枚举。
 * 返回归一后的四值枚举 value 与原文片段 evidence；语料无任何学历词时返回 null。
 * 纯函数、同输入同输出，不修改入参。
 */
function findEducationHit(corpus) {
  for (const [synonym, canonical] of Object.entries(EDUCATION_SYNONYMS)) {
    if (corpus.includes(synonym)) return { value: canonical, evidence: synonym };
  }
  for (const level of EDUCATION_LEVELS) {
    if (corpus.includes(level)) return { value: level, evidence: level };
  }
  return null;
}

/**
 * 学历（S25 三通道 + 同义词归一）：
 * ① 标签精确命中（学历：学士 等，含同义词归一）→ high，证据为整行标签；
 * ② 教育章节命中（含同义词）→ high，证据为命中的原文词；
 * ③ 全文命中（含同义词）→ medium；都不命中 → null + low。
 * value 一律输出归一后的四值枚举，evidence 保留原文片段，禁止编造。
 */
export function inferEducation(text, sections) {
  const normalized = normalizeText(text);

  const label = matchLabelLine(normalized, EDUCATION_LABELS);
  if (label) {
    const labelHit = findEducationHit(label.raw);
    if (labelHit) {
      return { value: labelHit.value, confidence: 'high', evidence: label.evidence };
    }
  }

  const educationSection = sections.find((s) => sectionKey(s) === 'education');
  if (educationSection) {
    const sectionHit = findEducationHit(educationSection.body);
    if (sectionHit) {
      return { value: sectionHit.value, confidence: 'high', evidence: sectionHit.evidence };
    }
  }

  const fullHit = findEducationHit(normalized);
  if (fullHit) {
    return { value: fullHit.value, confidence: 'medium', evidence: fullHit.evidence };
  }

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
    // S55：教育章节常见学制区间「2023.09-2027.06」，毕业年份取区间结束年份；
    // 只写单个日期时沿用原口径取该日期的年份；区间以「至今」结尾表示在读，不推导届别。
    const body = educationSection.body;
    const ongoing = body.match(/20\d{2}\s*[.\-/年]\s*\d{1,2}\s*月?\s*[-–—~至到]\s*(?:至今|今)/);
    const range = ongoing
      ? null
      : body.match(/(20\d{2})\s*[.\-/年]\s*\d{1,2}\s*月?\s*[-–—~至到]\s*(20\d{2})(?:\s*[.\-/年]\s*\d{1,2})?/);
    const bareDate = ongoing || range ? null : body.match(/(20\d{2})\s*[.\-/年]\s*\d{1,2}/);
    const year = range ? range[2] : bareDate?.[1];
    if (year) {
      return {
        value: `${year} 届`,
        confidence: 'medium',
        evidence: (range ? range[0] : bareDate[0]).trim(),
      };
    }
  }

  return { value: null, ...lowEvidence() };
}

// S25 空格分隔标签：「求职意向 数据分析」（水平空白代冒号，不含换行）；
// 限定 [^\S\n] 而非 \s，使独立成行的「求职意向」标题落到章节 medium 兜底通道，而非被本行通道抢先。
const SPACE_LABEL_TARGET_PATTERN =
  /(?:求职意向|目标方向|意向岗位|求职目标)[^\S\n]+([^\n：:]+)/;

// S25 章节兜底只认这两个新增 profile 标题的章节，避免把「个人信息」里的姓名行误判成目标方向
const TARGET_PROFILE_TITLES = ['求职意向', '个人简介'];

// 学历词全集（四值枚举 + 同义词原文），章节兜底时从候选中剔除
const EDUCATION_WORD_SET = new Set([
  ...EDUCATION_LEVELS,
  ...Object.keys(EDUCATION_SYNONYMS),
]);

/**
 * 目标方向章节兜底候选过滤：剔除城市词典词、学历词、纯数字与长度 > 12 的叙述句。
 * 同输入同输出，过滤不掉任何合法短词，也不臆测词典外的长句。
 */
function filterDirectionCandidate(token) {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (CITY_DICTIONARY.includes(trimmed)) return false;
  if (EDUCATION_WORD_SET.has(trimmed)) return false;
  if (/^\d+$/.test(trimmed)) return false;
  if (trimmed.length > 12) return false;
  return true;
}

/**
 * 目标方向（S25 双通道补漏）：
 * ① 冒号标签（目标方向：值 / 求职意向：值 …）→ high；
 * ② 空格分隔标签（求职意向 数据分析）→ high，证据为整行；
 * ③ 标签全漏时，读「求职意向/个人简介」profile 章节 body 首行切候选，过滤后命中 ≥1 → medium；
 * 都不命中 → 空数组 + low，禁止臆测。sections 可选，缺省回退纯标签口径，兼容旧调用。
 */
export function inferTargetDirections(text, sections = []) {
  const normalized = normalizeText(text);

  const label = matchLabelLine(normalized, TARGET_DIRECTION_LABELS);
  if (label) {
    const values = splitListValues(label.raw, { withSlash: true });
    if (values.length > 0) {
      return { values, confidence: 'high', evidence: label.evidence };
    }
  }

  const spaceMatch = normalized.match(SPACE_LABEL_TARGET_PATTERN);
  if (spaceMatch) {
    const values = splitListValues(spaceMatch[1].trim(), { withSlash: true });
    if (values.length > 0) {
      return { values, confidence: 'high', evidence: spaceMatch[0].trim() };
    }
  }

  const targetSections = sections.filter(
    (s) => sectionKey(s) === 'profile' && TARGET_PROFILE_TITLES.includes(s.title),
  );
  for (const section of targetSections) {
    const firstLine = section.body
      .split('\n')
      .map((line) => line.trim())
      .find(Boolean);
    if (!firstLine) continue;
    const candidates = splitListValues(firstLine, { withSlash: true }).filter(
      filterDirectionCandidate,
    );
    if (candidates.length > 0) {
      return { values: candidates, confidence: 'medium', evidence: firstLine };
    }
  }

  return { values: [], ...lowEvidence() };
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

// ---- S25 技能碎片治理 ----
// 包裹符号：含即拒，杜绝「（」「）」「报表）」之类碎片
const SKILL_WRAP_PATTERN = /[（）()【】《》「」[\]]/;
// 纯标点/纯符号/纯数字（含小数、百分号、空白） token
const SKILL_PUNCT_ONLY_PATTERN = /^[\p{P}\p{S}\s\d.%]+$/u;
const SKILL_LATIN_PATTERN = /[A-Za-z]/;
const SKILL_HAN_PATTERN = /[\u4e00-\u9fa5]/;
const SKILL_MAX_HAN_LENGTH = 6;
// 技能行显式分隔符（顿号/中英文逗号/斜杠/中英文分号）
const SKILL_LINE_DELIMITER_PATTERN = /[、,，/；;]/;
const SKILL_LINE_SPLIT_PATTERN = /[、,，/；;]+/;

// 整体命中技能词典：token 等于某条 canonical 或某个 pattern
function tokenHitsSkillLexicon(token) {
  return SKILL_LEXICON.some(
    (entry) => entry.canonical === token || entry.patterns.includes(token),
  );
}

/**
 * S25 技能 token 合理性闸（纯函数，可单测，同输入同输出）。按序判定：
 * ① trim 后长度 ≥ 2；
 * ② 不含 （）()【】《》「」[] 等包裹符号（含即拒）；
 * ③ 纯标点/纯符号/纯数字 token 拒；
 * ④ 含拉丁字母且无汉字的 token 必须整体命中 SKILL_LEXICON（拒 Text/to/the 叙述词），
 *    含内部空格的多词专有名词（如 Power BI）属显式分隔符分支保留的合法原词，放行；
 * ⑤ 纯汉字 token 必须命中词典 canonical/pattern 且长度 ≤ 6（拒叙述句片段）；
 * 中英混排（如 R语言）已过通用碎片闸，视为结构化技能名放行。
 */
export function isPlausibleSkillToken(token) {
  const value = String(token ?? '').trim();
  if (value.length < 2) return false;
  if (SKILL_WRAP_PATTERN.test(value)) return false;
  if (SKILL_PUNCT_ONLY_PATTERN.test(value)) return false;

  const hasLatin = SKILL_LATIN_PATTERN.test(value);
  const hasHan = SKILL_HAN_PATTERN.test(value);

  if (hasLatin && !hasHan) {
    if (tokenHitsSkillLexicon(value)) return true;
    if (/\s/.test(value)) return true;
    return false;
  }

  if (hasHan && !hasLatin) {
    return value.length <= SKILL_MAX_HAN_LENGTH && tokenHitsSkillLexicon(value);
  }

  return true;
}

function pushUniqueSkill(order, token) {
  if (!order.includes(token)) order.push(token);
}

// 无分隔符行：废止裸空白切分直收，只收该行的词典命中项（输出 canonical）
function collectLexiconHitsFromLine(line, order) {
  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((pattern) => line.includes(pattern))) {
      pushUniqueSkill(order, entry.canonical);
    }
  }
}

/**
 * 技能（S25 碎片治理）：
 * ① 技能章节按行扫描——显式分隔符行保留原文技能名（逐 token 过 isPlausibleSkillToken，仅滤碎片）；
 *    无分隔符行不再裸空白切分直收，只收词典命中项，杜绝中文叙述句被切成垃圾 token；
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
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      if (SKILL_LINE_DELIMITER_PATTERN.test(line)) {
        const tokens = line
          .split(SKILL_LINE_SPLIT_PATTERN)
          .map((token) => token.trim())
          .filter(Boolean);
        for (const token of tokens) {
          if (isPlausibleSkillToken(token)) pushUniqueSkill(order, token);
        }
      } else {
        collectLexiconHitsFromLine(line, order);
      }
    }
  }

  for (const entry of SKILL_LEXICON) {
    if (entry.patterns.some((pattern) => normalized.includes(pattern))) {
      pushUniqueSkill(order, entry.canonical);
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

// S25 职责 bullet 抬头：下一行以 - • · * 起始时，当前行视为无日期经历抬头
const EXPERIENCE_BULLET_PATTERN = /^[-•·*]/;
// S25 无日期抬头行长度上限，超过即按职责句处理，避免把长叙述误判为抬头
const EXPERIENCE_HEADING_MAX_LENGTH = 30;

/**
 * S25 无日期经历抬头判定（纯函数，可单测）。
 * 行 trim 后长度 ≤ 30，且满足以下三者之一即判为抬头：
 * ① 含 ｜ 或 | 分隔；② 含「职位：」；③ 下一行是职责 bullet（^[-•·*]）或含 ACTION_VERBS。
 * nextLine 可选，缺省时只按行内特征判定，兼容单参数单测。
 */
export function detectExperienceHeading(line, nextLine = '') {
  const trimmed = String(line ?? '').trim();
  if (!trimmed || trimmed.length > EXPERIENCE_HEADING_MAX_LENGTH) return false;
  // 自身就是职责 bullet 的行属于 duty 内容，不可能是抬头（避免短 bullet 因下一行也是 bullet 被误判）
  if (EXPERIENCE_BULLET_PATTERN.test(trimmed)) return false;
  if (/[｜|]/.test(trimmed)) return true;
  if (/职位[：:]/.test(trimmed)) return true;
  const next = String(nextLine ?? '').trim();
  if (next) {
    if (EXPERIENCE_BULLET_PATTERN.test(next)) return true;
    if (ACTION_VERBS.some((verb) => next.includes(verb))) return true;
  }
  return false;
}

/**
 * S25 无日期孤儿行兜底切条目：
 * 命中抬头则开新条目（period 为空串，字段形状不变）；否则并入当前兜底条目 duty；
 * 整章开头尚判不出抬头时，先开一条 name 为空的保底条目兜住全文，禁止静默丢内容。
 */
function collectDatelessEntries(orphanLines) {
  const fallback = [];
  let current = null;
  for (let index = 0; index < orphanLines.length; index += 1) {
    const line = orphanLines[index];
    const nextLine = orphanLines[index + 1] ?? '';
    if (detectExperienceHeading(line, nextLine)) {
      current = { header: line, bodyLines: [] };
      fallback.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    } else {
      current = { header: '', bodyLines: [line] };
      fallback.push(current);
    }
  }
  return fallback;
}

// 经历条目 → ParsedExperience 形状：日期条目与无日期兜底条目共用同一映射，保证字段形状恒定
function buildExperienceEntry(kind, entry) {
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

  return { kind, name, role, period, actionWords, metrics, toolStack };
}

/**
 * 经历（S25 日期主通道 + 无日期兜底）：
 * ① 日期区间标题行主通道保持不变；
 * ② 首个日期行之前、或整章无日期的孤儿行进兜底，按 detectExperienceHeading 切无日期条目，
 *    period 为空串（不是 null），name/role 走既有 splitHeader，duty/metrics/actionWords/toolStack 口径不变；
 * ③ 整章判不出抬头至少产出 1 条 name 为空、duty 为全文的条目，禁止静默丢内容。
 * ParsedExperience 字段形状保持不变。
 */
export function inferExperiences(sections) {
  const experiences = [];

  for (const section of sections) {
    const kind = SECTION_KIND_MAP[section.sectionKey];
    if (!kind) continue;

    const lines = section.body.split('\n').map((line) => line.trim()).filter(Boolean);
    const datedEntries = [];
    const orphanLines = [];
    let current = null;
    for (const line of lines) {
      if (PERIOD_PATTERN.test(line)) {
        current = { header: line, bodyLines: [] };
        datedEntries.push(current);
      } else if (current) {
        current.bodyLines.push(line);
      } else {
        orphanLines.push(line);
      }
    }

    for (const entry of datedEntries) {
      experiences.push(buildExperienceEntry(kind, entry));
    }
    for (const entry of collectDatelessEntries(orphanLines)) {
      experiences.push(buildExperienceEntry(kind, entry));
    }
  }

  return experiences;
}

// 标签词典再导出：便于解析器与测试复用同一口径
export { COHORT_LABELS, EDUCATION_LABELS };
