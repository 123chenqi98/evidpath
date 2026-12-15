import type { ParsedResume } from '@/types';

export interface ResumeSection {
  id: string;
  kind: string;
  title: string;
  body: string;
  /**
   * 分段编辑模型（仅实习/项目等分段板块有值）。
   * 存在时 body 恒等于 joinEntries(entries)：对分段的任何修改都必须经 setEntries，
   * 导出、打印与账号备份仍只读 body。
   */
  entries?: ResumeEntry[];
}

/** 一段经历：抬头 + 日期 + 正文 */
export interface ResumeEntry {
  /** 段 id：拆分时按序号生成，移动/删除后保持不变 */
  id: string;
  /** 抬头：日期以外的文本（组织 / 项目名 + 角色） */
  heading: string;
  /** 日期区间原文；未识别为空串 */
  period: string;
  /** 原文中日期位于抬头开头：重组抬头时保持「日期在前」的原顺序 */
  periodLeads: boolean;
  /** 抬头下方的正文 */
  body: string;
}

const COMPLETE_SECTIONS = [
  ['profile', '个人信息'],
  ['education', '教育经历'],
  ['internship', '实习经历'],
  ['project', '项目经历'],
  ['personal', '个人经历'],
] as const;

/** 可分段的板块类型：实习 / 项目 / 个人 / 校园 / 教育 */
const ENTRY_SECTION_KINDS: ReadonlySet<string> = new Set([
  'internship',
  'project',
  'personal',
  'campus',
  'education',
]);

// 与 server/parsers/lexicons.js 的 PERIOD_PATTERN 同值同口径（前端独立声明，不 import 服务端）
const PERIOD_PATTERN =
  /20\d{2}\s*[.\-年/]\s*\d{1,2}\s*月?\s*(?:[-–—~至到]\s*(?:20\d{2}\s*[.\-年/]\s*\d{1,2}\s*月?|至今|今))?/;
const BULLET_PATTERN = /^[-•·*]/;
// 日期独占一行时，可被提升为抬头的上一行长度上限；含数字的句子（多为指标/职责）不提升
const PROMOTABLE_TITLE_MAX_LENGTH = 30;
// 无日期抬头行的长度上限，与 server/parsers/resumeSections.js 的 EXPERIENCE_HEADING_MAX_LENGTH 同值
const HEADER_MAX_LENGTH = 30;

export function isEntrySection(kind: string): boolean {
  return ENTRY_SECTION_KINDS.has(kind);
}

export function buildDocumentSections(parsed: ParsedResume): ResumeSection[] {
  const sections = (parsed.documentSections ?? []).map((section, index) => ({
    ...section,
    kind: section.kind === 'preamble' ? 'profile' : section.kind,
    id: `parsed-${index}`,
  }));
  if (!sections.length && parsed.meta?.rawText.trim()) {
    sections.push({ id: 'parsed-original', kind: 'full', title: '待归类原文', body: parsed.meta.rawText });
  }
  if (sections.some((section) => section.kind !== 'full')) {
    for (const [kind, title] of COMPLETE_SECTIONS) {
      if (!sections.some((section) => section.kind === kind)) {
        sections.push({ id: `missing-${kind}`, kind, title, body: '' });
      }
    }
  }
  return initEntries(sections);
}

export function serializeResume(sections: ResumeSection[], format: 'markdown' | 'text'): string {
  return sections
    .filter((section) => section.body.trim())
    .map((section) => {
      const title = section.title.trim().replace(/[\r\n]+/g, ' ') || '附加信息';
      return `${format === 'markdown' ? '## ' : ''}${title}\n\n${section.body.trim()}`;
    })
    .join('\n\n');
}

// 「毕业时间：2027.06」这类带冒号标签的日期行是字段值而非经历抬头
const LABELED_DATE_PATTERN = /^[\u4e00-\u9fa5A-Za-z\s（）()]{1,12}[：:]\s*20\d{2}/;

/**
 * 抬头行判定：含日期区间；或短行且带「｜ / | / 职位：」分隔符的无日期抬头
 * （与 server/parsers/resumeSections.js detectExperienceHeading 的前两类同口径）。bullet 行不算抬头。
 */
function isEntryHeader(line: string): boolean {
  if (!line || BULLET_PATTERN.test(line)) return false;
  if (PERIOD_PATTERN.test(line)) return !LABELED_DATE_PATTERN.test(line);
  return line.length <= HEADER_MAX_LENGTH && /[｜|]|职位[：:]/.test(line);
}

/** 把正文按抬头行拆成若干段；没有任何抬头行时整段作为唯一一段 */
export function splitEntries(body: string): ResumeEntry[] {
  const lines = String(body ?? '').replace(/\r/g, '').split('\n');
  const blocks: Array<{ header: string; lines: string[]; promoted: string }> = [];
  const orphans: string[] = [];
  let current: { header: string; lines: string[]; promoted: string } | null = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (isEntryHeader(trimmed)) {
      current = { header: trimmed, lines: [], promoted: '' };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
    } else {
      orphans.push(line);
    }
  }

  if (blocks.length === 0) {
    return [{ id: 'e0', heading: '', period: '', periodLeads: false, body: lines.join('\n').trim() }];
  }

  // 日期独占一行时，把紧邻其上的短标题行（如公司/项目名）提升为抬头
  blocks.forEach((block, index) => {
    if (block.header.replace(PERIOD_PATTERN, '').trim()) return;
    const source = index === 0 ? orphans : blocks[index - 1].lines;
    const candidate = source[source.length - 1]?.trim() ?? '';
    if (
      candidate &&
      candidate.length <= PROMOTABLE_TITLE_MAX_LENGTH &&
      !BULLET_PATTERN.test(candidate) &&
      !/\d/.test(candidate)
    ) {
      block.promoted = candidate;
      source.pop();
    }
  });

  return blocks.map((block, index) => {
    const match = block.header.match(PERIOD_PATTERN);
    const period = match ? match[0].trim() : '';
    const start = match?.index ?? 0;
    const end = start + period.length;
    const before =
      block.promoted ||
      (match ? block.header.slice(0, start) : block.header).replace(/[｜|\s]+$/, '').trim();
    const after = match ? block.header.slice(end).replace(/^[｜|\s]+/, '').trim() : '';
    const sourceLines = index === 0 ? [...orphans, ...block.lines] : block.lines;

    return {
      id: `e${index}`,
      heading: [before, after].filter(Boolean).join(' '),
      period,
      periodLeads: before === '',
      body: sourceLines.join('\n').trim(),
    };
  });
}

function entryHeader(entry: ResumeEntry): string {
  const parts = entry.periodLeads ? [entry.period, entry.heading] : [entry.heading, entry.period];
  return parts.filter((part) => part.trim()).join(' ').trim();
}

/** 分段重组为正文：每段 = 抬头行 + 正文，段间以换行分隔 */
export function joinEntries(entries: ResumeEntry[]): string {
  return entries
    .map((entry) => [entryHeader(entry), entry.body.trim()].filter(Boolean).join('\n'))
    .join('\n');
}

/** 为尚无分段模型的分段板块生成 entries；幂等，不改 body */
export function initEntries(sections: ResumeSection[]): ResumeSection[] {
  return sections.map((section) =>
    section.entries || !isEntrySection(section.kind)
      ? section
      : { ...section, entries: splitEntries(section.body) },
  );
}

/** 更新分段模型的唯一入口：同步重算 body，保证导出、打印与备份读到最新内容 */
export function setEntries(section: ResumeSection, entries: ResumeEntry[]): ResumeSection {
  return { ...section, entries, body: joinEntries(entries) };
}

export function sectionEntries(section: ResumeSection): ResumeEntry[] {
  return section.entries ?? splitEntries(section.body);
}

function nextEntryId(entries: ResumeEntry[]): string {
  let counter = entries.length;
  let id = `e${counter}`;
  while (entries.some((entry) => entry.id === id)) {
    counter += 1;
    id = `e${counter}`;
  }
  return id;
}

const EMPTY_ENTRY: ResumeEntry = { id: '', heading: '', period: '', periodLeads: false, body: '' };

export function updateEntry(
  section: ResumeSection,
  entryId: string,
  patch: Partial<Pick<ResumeEntry, 'heading' | 'period' | 'body'>>,
): ResumeSection {
  const entries = sectionEntries(section);
  return setEntries(
    section,
    entries.map((entry) => (entry.id === entryId ? { ...entry, ...patch } : entry)),
  );
}

export function addEntry(section: ResumeSection): ResumeSection {
  const entries = sectionEntries(section);
  return setEntries(section, [...entries, { ...EMPTY_ENTRY, id: nextEntryId(entries) }]);
}

/** 删除一段；仅剩一段时改为清空，保证板块始终保留可编辑的一段 */
export function removeEntry(section: ResumeSection, entryId: string): ResumeSection {
  const entries = sectionEntries(section);
  if (entries.length === 1) {
    return setEntries(section, [{ ...EMPTY_ENTRY, id: entries[0].id }]);
  }
  return setEntries(section, entries.filter((entry) => entry.id !== entryId));
}

export function moveEntry(section: ResumeSection, entryId: string, offset: -1 | 1): ResumeSection {
  const entries = sectionEntries(section);
  const from = entries.findIndex((entry) => entry.id === entryId);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= entries.length) return section;
  const next = [...entries];
  [next[from], next[to]] = [next[to], next[from]];
  return setEntries(section, next);
}
