// S24 岗位池表格化视图模型：纯函数/纯数据模块，node 环境可直接单测。
// 纪律：
// 1. 仅 import type 与 filters 的只读常量 EDUCATION_ORDER，不 import React/DOM/fetch/storage，不触网、不碰存储。
// 2. 只读入参，不修改原 Job 与原数组；技能截断走 slice 生成新数组，杜绝污染源数据。
// 3. 所有计数零值兜底，严禁 NaN/undefined；分页对负数/NaN/Infinity/超大值统一安全钳制，不伪造服务端总数。
import type { Job } from '@/types';
import { EDUCATION_ORDER } from './filters';
import type { JobFilterState } from './filters';
import { splitJobTitleItems } from '../cluster/clusterConstants';

/** 对标 ai-job /jobs：每页固定 20 条；分页为前端纯切片，不新增后端接口 */
export const PAGE_SIZE = 20;

/**
 * S31 截止状态三态：
 * - open：文本解析为明确公历日期且按中国当地日历仍在投递期（含截止日当天）；
 * - closed：文本解析为明确公历日期且当地日历已过截止日（次日起）；
 * - unknown：null/空串/「—」/「招满即止」等一切无法解析为明确日期的输入，绝不臆断。
 */
export type DeadlineStatus = 'open' | 'closed' | 'unknown';

/** 行视图模型：列值固定，供 JobTable 语义化表格渲染 */
export interface JobTableRow {
  id: string;
  company: string;
  sourceLabel: string;
  recruitType: string;
  title: string;
  /** requiredSkills 前 3 个（新数组），超出部分由 CSS 截断处理 */
  skillTags: string[];
  city: string;
  cohort: string;
  education: string;
  /** origin.deadline 缺省（null/undefined/空串）统一回落 '—' */
  deadline: string;
  /** S31 截止三态，由 resolveDeadlineStatus 按可注入时钟纯函数算出；unknown 不拦截投递入口 */
  deadlineStatus: DeadlineStatus;
  /** origin.kind === 'remote'；远程岗不进 match/集群引擎，行内只给外链 */
  isRemote: boolean;
  applyUrl: string | null;
  announcementUrl: string | null;
  /** S57：行业 / 企业性质原文（多值），缺失为 null；渲染层最多展示两个 chip。 */
  industry: string | null;
  companyNature: string | null;
  /** S57：长标题拆分后的首个职位名与职位总数，供首列压缩展示。 */
  titleHeadline: string;
  titleCount: number;
}

/** 顶部统计条三项计数，同输入同输出，空数组三项全 0 */
export interface JobTableStats {
  /** S31 收录口径：聚合目录收录岗位总数 = jobs.length，不区分在招/截止 */
  total: number;
  /** 27 届岗位数（届别命中 2027 毕业届别） */
  cohort2027: number;
  /** 本科起可投数（学历序位 ≤ 本科） */
  bachelorReachable: number;
}

/** S56 统计卡视图模型：官方口径与快照实测口径分列，页面不混用 */
export interface JobStatsCard {
  key: 'companies' | 'positions' | 'browsable';
  value: string;
  label: string;
  hint: string;
}

/** 计数展示：负数/非有限数一律回落「—」，绝不把脏值渲染成数字 */
function formatCount(value: unknown): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return '—';
  return Math.round(numeric).toLocaleString('zh-CN');
}

/**
 * S56 三卡统计：前两卡为官方统计口径（收录公司 / 收录岗位），第三卡为当前可浏览记录数，
 * 27 届与本科起可投作为实测明细放进第三卡提示，避免把官方公司数误读成岗位数。
 * 入参为 GET /api/jobs/stats；未取到时 card 值为「—」，不伪造 0。
 */
export function buildJobStatsCards(stats: unknown): JobStatsCard[] {
  const source = stats && typeof stats === 'object' ? (stats as Record<string, unknown>) : {};
  const definitions =
    source.definitions && typeof source.definitions === 'object'
      ? (source.definitions as Record<string, unknown>)
      : {};
  const definitionOf = (key: string, fallback: string): string => {
    const value = definitions[key];
    return typeof value === 'string' && value.trim() ? value.trim() : fallback;
  };
  return [
    {
      key: 'companies',
      value: formatCount(source.companies),
      label: '收录公司',
      hint: definitionOf('companies', '官方统计口径：汇总表收录的招聘企业数'),
    },
    {
      key: 'positions',
      value: formatCount(source.positions),
      label: '收录岗位',
      hint: definitionOf('positions', '官方统计口径：一条公告可含多个职位'),
    },
    {
      key: 'browsable',
      value: formatCount(source.browsableRecords),
      label: '当前可浏览',
      hint: `27 届 ${formatCount(source.campus2027)} · 本科起可投 ${formatCount(
        source.bachelorReachable,
      )}（快照实测）`,
    },
  ];
}

/** 纯分页切片结果：items 为当前页行，附带安全钳制后的分页元信息 */
export interface PaginatedRows {
  items: JobTableRow[];
  page: number;
  pageSize: number;
  totalPages: number;
  total: number;
}

const SKILL_TAG_LIMIT = 3;
const MISSING_DEADLINE = '—';
const BACHELOR_INDEX = EDUCATION_ORDER.indexOf('本科');

/**
 * 27 届口径（基于真实聚合数据勘察）：
 * - 种子岗届别为完整年份「2027 届」，含子串 '2027'；
 * - 远程适配器产出短写「27届」（target 缺失时为空串），不含 '2027' 但同指 2027 毕业届别。
 * 两种写法须同时命中，否则远程校招岗会被漏统；'2028 届'/'26届'/空串均不计入。
 */
function isCohort2027(cohort: unknown): boolean {
  const text = typeof cohort === 'string' ? cohort : '';
  return text.includes('2027') || text.includes('27');
}

/** 顶部三项统计：纯聚合，不编造后端未提供的指标 */
export function buildJobTableStats(jobs: Job[]): JobTableStats {
  const list = Array.isArray(jobs) ? jobs : [];
  let cohort2027 = 0;
  let bachelorReachable = 0;

  for (const job of list) {
    if (isCohort2027(job?.cohortRequired)) {
      cohort2027 += 1;
    }
    const educationIndex = EDUCATION_ORDER.findIndex((level) => level === job?.educationRequired);
    // 序位合法且 ≤ 本科：大专(0)/本科(1) 计入，硕士(2)/博士(3) 不计入；未知学历(-1) 不臆断计入
    if (educationIndex >= 0 && educationIndex <= BACHELOR_INDEX) {
      bachelorReachable += 1;
    }
  }

  return { total: list.length, cohort2027, bachelorReachable };
}

const chinaDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** 仅对明确公历日期判断截止状态。按中国日历比较，截止当天仍可投。 */
export function resolveDeadlineStatus(
  deadlineText: unknown,
  now: Date = new Date(),
): DeadlineStatus {
  if (typeof deadlineText !== 'string') return 'unknown';
  const text = deadlineText.trim();
  if (!text || text === MISSING_DEADLINE) return 'unknown';

  // 整串锚定：年 4 位 + 分隔符 + 月 1~2 位 + 分隔符 + 日 1~2 位（中文写法末尾「日」可选）；
  // 任何夹带其他文字（如「招满即止」「截止 2026/12/31」）都无法命中，回落 unknown。
  const match = text.match(/^(\d{4})(?:([/.-])(\d{1,2})\2(\d{1,2})|年(\d{1,2})月(\d{1,2})日?)$/);
  if (!match) return 'unknown';

  const year = Number(match[1]);
  const month = Number(match[3] ?? match[5]);
  const day = Number(match[4] ?? match[6]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || !Number.isFinite(now.getTime())) return 'unknown';

  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthDays[month - 1]) return 'unknown';

  const parts = chinaDate.formatToParts(now);
  const current = (type: 'year' | 'month' | 'day') =>
    Number(parts.find((part) => part.type === type)?.value);
  const deadlineOrdinal = year * 10000 + month * 100 + day;
  const nowOrdinal = current('year') * 10000 + current('month') * 100 + current('day');
  return nowOrdinal <= deadlineOrdinal ? 'open' : 'closed';
}

/** 把 Job 映射为表格行视图模型；只读入参，不改原对象与原数组 */
export function buildJobRow(job: Job): JobTableRow {
  const origin = job.origin;
  const rawDeadline = origin?.deadline;
  // deadline 文本透传契约不变：缺省统一回落 '—'；三态由同一文本经纯函数派生
  const deadlineText = rawDeadline ? rawDeadline : MISSING_DEADLINE;
  const titleItems = splitJobTitleItems(job.title);
  const titleHeadline = titleItems[0] ?? job.title ?? '';
  const rawIndustry = typeof origin?.industry === 'string' ? origin.industry.trim() : '';
  const rawNature = typeof origin?.companyNature === 'string' ? origin.companyNature.trim() : '';

  return {
    id: job.id,
    company: job.company,
    sourceLabel: origin?.sourceLabel ?? '',
    recruitType: job.recruitType,
    title: job.title,
    // slice 返回新数组，原 requiredSkills 保持不变
    skillTags: job.requiredSkills.slice(0, SKILL_TAG_LIMIT),
    city: job.city,
    cohort: job.cohortRequired,
    education: job.educationRequired,
    deadline: deadlineText,
    deadlineStatus: resolveDeadlineStatus(deadlineText),
    isRemote: origin?.kind === 'remote',
    applyUrl: origin?.applyUrl ?? null,
    announcementUrl: origin?.announcementUrl ?? null,
    industry: rawIndustry || null,
    companyNature: rawNature || null,
    titleHeadline,
    titleCount: titleItems.length,
  };
}

/**
 * S57 分页跳转输入解析：只接受 1..totalPages 的正整数（字符串或数字）。
 * 空串、小数、负数、非数字、超出总页数一律返回 null，由组件保持/回退当前页。
 */
export function parsePageJump(raw: unknown, totalPages: unknown): number | null {
  const total = toPositiveInt(totalPages, 1);
  let numeric: number;
  if (typeof raw === 'number') {
    numeric = raw;
  } else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    numeric = Number(raw.trim());
  } else {
    return null;
  }
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > total) return null;
  return numeric;
}

/** 正整数兜底：非有限数/非正数回退 fallback，杜绝 NaN/0/负页容 */
function toPositiveInt(value: unknown, fallback: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
  return Math.floor(numeric);
}

/**
 * 前端纯分页切片（1-based 页码）：
 * - NaN → 第 1 页；±Infinity → 末页；负数/零 → 第 1 页；超大有限值 → 末页钳制；
 * - 空数组安全返回第 1 页空切片；pageSize 非法时回退 PAGE_SIZE。
 */
export function paginateRows(
  rows: JobTableRow[],
  page: number,
  pageSize: number = PAGE_SIZE,
): PaginatedRows {
  const safeRows = Array.isArray(rows) ? rows : [];
  const total = safeRows.length;
  const size = toPositiveInt(pageSize, PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(total / size));

  let target = Number(page);
  if (Number.isNaN(target)) target = 1;
  if (!Number.isFinite(target)) target = totalPages;
  target = Math.floor(target);
  if (target < 1) target = 1;
  const safePage = Math.min(target, totalPages);

  const start = (safePage - 1) * size;
  return {
    items: safeRows.slice(start, start + size),
    page: safePage,
    pageSize: size,
    totalPages,
    total,
  };
}

/* ============================================================================
   S40 岗位池交互效率：以下仍是纯函数/纯数据，node 环境可直接单测。
   纪律：不 import React/DOM/fetch/storage，不读写浏览器存储，不修改入参；
   收藏/筛选的会话保持由组件层负责，本模块只产出与消费普通数组/对象。
   ============================================================================ */

/** 对比可选上下限：与 S18 对比决策台口径一致（2–5 个），不新造第二套口径 */
export const COMPARE_MIN = 2;
export const COMPARE_MAX = 5;

/** 长列表阈值：当前页超过该行数时提供「回到顶部」，避免看完 20 行再手滚回去 */
export const BACK_TO_TOP_THRESHOLD = 10;

/** 已选筛选条件标签：供筛选区回显已生效条件，可逐个移除 */
export interface ActiveFilterChip {
  key: keyof JobFilterState;
  label: string;
  value: string;
}

/** 标签固定顺序：与筛选控件从左到右的排列一致，回显不乱序 */
const FILTER_CHIP_META: ReadonlyArray<{ key: keyof JobFilterState; label: string }> = [
  { key: 'keyword', label: '关键词' },
  { key: 'city', label: '城市' },
  { key: 'education', label: '学历' },
  { key: 'direction', label: '方向' },
  { key: 'recruitType', label: '招聘类型' },
];

/** 汇总已生效条件：空串/纯空格视为未选择，不产出标签；同输入同输出 */
export function buildActiveFilterChips(filter: JobFilterState): ActiveFilterChip[] {
  if (!filter) return [];
  const chips: ActiveFilterChip[] = [];
  for (const meta of FILTER_CHIP_META) {
    const raw = filter[meta.key];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value) chips.push({ key: meta.key, label: meta.label, value });
  }
  return chips;
}

/** 移除单个条件：返回新对象，其余条件原样保留，不修改入参 */
export function removeFilterChip(filter: JobFilterState, key: keyof JobFilterState): JobFilterState {
  const fallback: JobFilterState = {
    keyword: '',
    city: '',
    education: '',
    direction: '',
    recruitType: '',
  };
  const base = filter ?? fallback;
  const next: JobFilterState = {
    keyword: base.keyword,
    city: base.city,
    education: base.education,
    direction: base.direction,
    recruitType: base.recruitType,
  };
  if (key in next) next[key] = '';
  return next;
}

/**
 * 会话恢复用：把任意已解析 JSON 收敛成合法筛选状态。
 * 非对象、字段缺失、字段类型不符一律回落空串，绝不把脏数据带进筛选。
 */
export function normalizeFilterState(value: unknown): JobFilterState {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const read = (key: keyof JobFilterState): string => {
    const raw = source[key];
    return typeof raw === 'string' ? raw : '';
  };
  return {
    keyword: read('keyword'),
    city: read('city'),
    education: read('education'),
    direction: read('direction'),
    recruitType: read('recruitType'),
  };
}

/** 多选加入/移出对比：已选则移除；未选且未达上限则追加；返回新数组，不修改入参 */
export function toggleCompareSelection(
  ids: readonly string[],
  jobId: string,
  max: number = COMPARE_MAX,
): string[] {
  const list = Array.isArray(ids) ? [...ids] : [];
  if (typeof jobId !== 'string' || jobId === '') return list;
  if (list.includes(jobId)) return list.filter((id) => id !== jobId);
  if (list.length >= toPositiveInt(max, COMPARE_MAX)) return list;
  return [...list, jobId];
}

/** 发起对比的门禁：数量落在 [min,max] 之间才可一键对比 */
export function canCompare(
  ids: readonly string[],
  min: number = COMPARE_MIN,
  max: number = COMPARE_MAX,
): boolean {
  const count = Array.isArray(ids) ? ids.length : 0;
  return count >= toPositiveInt(min, COMPARE_MIN) && count <= toPositiveInt(max, COMPARE_MAX);
}

/** 收藏开关：返回新数组，不修改入参；空 id 原样返回 */
export function toggleFavoriteId(ids: readonly string[], jobId: string): string[] {
  const list = Array.isArray(ids) ? [...ids] : [];
  if (typeof jobId !== 'string' || jobId === '') return list;
  return list.includes(jobId) ? list.filter((id) => id !== jobId) : [...list, jobId];
}

/** 是否展示「回到顶部」：仅当当前页行数超过阈值，短列表不出现多余控件 */
export function shouldShowBackToTop(rowCount: number): boolean {
  return Number.isFinite(rowCount) && rowCount > BACK_TO_TOP_THRESHOLD;
}

/** 已选岗位并排对照的一行：label 为字段名，values 与传入行顺序严格对齐 */
export interface CompareField {
  label: string;
  values: string[];
}

/** 缺失值统一展示为「—」，与表格 deadline 口径一致，不臆造内容 */
const MISSING_CELL = '—';

/**
 * 已选岗位字段对照矩阵：只用岗位目录的真实字段（不重新打分、不新增模型调用）。
 * 空入参返回空数组，调用方无需额外判空。
 */
export function buildCompareMatrix(rows: JobTableRow[]): CompareField[] {
  const list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return [];
  const cell = (value: string | null | undefined): string => {
    const text = typeof value === 'string' ? value.trim() : '';
    return text ? text : MISSING_CELL;
  };
  return [
    { label: '公司', values: list.map((row) => cell(row.company)) },
    { label: '招聘岗位', values: list.map((row) => cell(row.title)) },
    { label: '地点', values: list.map((row) => cell(row.city)) },
    { label: '届别', values: list.map((row) => cell(row.cohort)) },
    { label: '学历', values: list.map((row) => cell(row.education)) },
    { label: '招聘类型', values: list.map((row) => cell(row.recruitType)) },
    {
      label: '网申截止',
      // 已截止与 S31 同一事实来源（deadlineStatus），只做文案标注，不改判定
      values: list.map((row) =>
        row.deadlineStatus === 'closed'
          ? `${cell(row.deadline)}（已截止）`
          : cell(row.deadline),
      ),
    },
    {
      label: '必备技能',
      values: list.map((row) =>
        row.skillTags.length > 0 ? row.skillTags.join('、') : MISSING_CELL,
      ),
    },
  ];
}

/** 抽屉内可跳转的分区键：与 JobDrawer 实际渲染的分区一一对应 */
export type DrawerSectionKey = 'apply' | 'risk' | 'match' | 'plan' | 'interview' | 'jd' | 'parsed';

export interface DrawerSection {
  key: DrawerSectionKey;
  label: string;
}

/** 锚点就是区块：同一份定义，不允许另写一套顺序（S45 修 P3 的根因） */
export type DrawerAnchor = DrawerSection;

export interface DrawerAnchorInput {
  /** 远程岗：有官方投递区与解耦的 JD 原文 */
  isRemote: boolean;
  /** 解析结果已就绪（种子岗多数分区依赖它） */
  hasProfile: boolean;
  /** 种子岗风险线索非空才渲染风险区块 */
  hasRiskClues: boolean;
}

/**
 * 远程岗正文渲染顺序的唯一权威定义：官方投递 → JD 原文 → 风险线索 → 结构化解析。
 * 远程岗的 JD 原文与解析三态解耦、紧跟投递区渲染，因此排在风险线索之前。
 */
const REMOTE_SECTION_LAYOUT: readonly DrawerSection[] = [
  { key: 'apply', label: '官方投递' },
  { key: 'jd', label: 'JD 原文' },
  { key: 'risk', label: '风险线索' },
  { key: 'parsed', label: '结构化解析' },
];

/**
 * 种子岗正文渲染顺序的唯一权威定义：风险线索 → 匹配分析 → 简历方案 → 面试题单 → JD 原文 → 结构化解析。
 * 投递看板与决策集群入口无锚点，由 JobDrawer 固定渲染在首个锚点区块之前。
 */
const SEED_SECTION_LAYOUT: readonly DrawerSection[] = [
  { key: 'risk', label: '风险线索' },
  { key: 'match', label: '匹配分析' },
  { key: 'plan', label: '简历方案' },
  { key: 'interview', label: '面试题单' },
  { key: 'jd', label: 'JD 原文' },
  { key: 'parsed', label: '结构化解析' },
];

/** 单键可见性：与 JobDrawer 各分区的条件渲染一一对应，不可见的分区绝不产出锚点 */
function isDrawerSectionRendered(key: DrawerSectionKey, input: DrawerAnchorInput): boolean {
  switch (key) {
    case 'apply':
      return input.isRemote;
    // 远程岗在 profile 就绪后恒渲染风险区块（无线索时如实提示），种子岗仅在有线索时渲染
    case 'risk':
      return input.hasProfile && (input.isRemote || input.hasRiskClues);
    // 匹配分析 / 简历方案 / 面试题单是种子岗专属分区
    case 'match':
    case 'plan':
    case 'interview':
      return input.hasProfile && !input.isRemote;
    case 'jd':
      return input.isRemote || input.hasProfile;
    case 'parsed':
      return input.hasProfile;
    default:
      return false;
  }
}

/**
 * 抽屉正文区块（锚点条同源）：按真实渲染顺序输出当前存在的区块，
 * JobDrawer 直接遍历本函数结果渲染正文，锚点条与正文不可能再各写一套顺序。
 */
export function resolveDrawerSections(input: DrawerAnchorInput): DrawerSection[] {
  const normalized: DrawerAnchorInput = {
    isRemote: input?.isRemote === true,
    hasProfile: input?.hasProfile === true,
    hasRiskClues: input?.hasRiskClues === true,
  };
  const layout = normalized.isRemote ? REMOTE_SECTION_LAYOUT : SEED_SECTION_LAYOUT;
  return layout.filter((section) => isDrawerSectionRendered(section.key, normalized));
}

/**
 * 抽屉分区锚点：由 resolveDrawerSections 逐项派生（不另写顺序），
 * 因此「锚点顺序 === 区块顺序」由构造保证，且只输出真实存在的分区，绝不生成点了会落空的死锚点。
 */
export function buildDrawerAnchors(input: DrawerAnchorInput): DrawerAnchor[] {
  return resolveDrawerSections(input).map((section) => ({
    key: section.key,
    label: section.label,
  }));
}
