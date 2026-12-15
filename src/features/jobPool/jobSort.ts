/**
 * S57 岗位池排序与截止时间解析纯函数模型。
 * 所有排序均返回新数组，不修改入参；缺失值一律稳定排到末尾，不用当前时间伪造。
 */
import type { Job } from '@/types';

export type SortKey = 'latest' | 'educationAsc' | 'companyName' | 'deadlineNear';

export const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'latest', label: '最新更新' },
  { value: 'educationAsc', label: '学历门槛从低到高' },
  { value: 'companyName', label: '公司名称' },
  { value: 'deadlineNear', label: '截止时间从近到远' },
];

export const DEFAULT_SORT: SortKey = 'latest';

const EDUCATION_RANK: Record<string, number> = {
  大专: 0,
  本科: 1,
  硕士: 2,
  博士: 3,
};

/** 学历序位；「未注明」或任何未知值返回 -1，由调用方决定排尾。 */
export function getEducationRank(level: unknown): number {
  return typeof level === 'string' && Object.prototype.hasOwnProperty.call(EDUCATION_RANK, level)
    ? EDUCATION_RANK[level]
    : -1;
}

function updatedTimeOf(job: Job): number {
  const raw = job.origin?.updatedAt;
  if (typeof raw !== 'string' || raw.trim() === '') return 0;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? time : 0;
}

/**
 * 把截止文本解析为 YYYYMMDD 整数以便比较。
 * 支持 2027-06-30 / 2027/6/30 / 2027.6.30 / 2027年6月30日；
 * 「招满即止」「长期有效」「未注明」等非公历日期返回 null。
 */
export function parseDeadlineOrdinal(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const value = text.trim();
  if (!value || value === '—' || value === '未注明') return null;
  const match =
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value) ??
    /^(\d{4})年(\d{1,2})月(\d{1,2})日?$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  const isLeapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, isLeapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthDays[month - 1]) return null;
  return year * 10000 + month * 100 + day;
}

function compareId(a: Job, b: Job): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** 按指定维度排序；同序位用 id 兜底，保证顺序稳定可复现。 */
export function sortJobs(jobs: readonly Job[], key: SortKey): Job[] {
  const list = Array.isArray(jobs) ? [...jobs] : [];
  switch (key) {
    case 'educationAsc':
      return list.sort((a, b) => {
        const rankA = getEducationRank(a.educationRequired);
        const rankB = getEducationRank(b.educationRequired);
        // 未注明（-1）排到最后。
        const orderA = rankA < 0 ? Number.MAX_SAFE_INTEGER : rankA;
        const orderB = rankB < 0 ? Number.MAX_SAFE_INTEGER : rankB;
        if (orderA !== orderB) return orderA - orderB;
        const company = a.company.localeCompare(b.company, 'zh-Hans-CN');
        return company !== 0 ? company : compareId(a, b);
      });
    case 'companyName':
      return list.sort((a, b) => {
        const company = a.company.localeCompare(b.company, 'zh-Hans-CN');
        return company !== 0 ? company : compareId(a, b);
      });
    case 'deadlineNear':
      return list.sort((a, b) => {
        const ordinalA = parseDeadlineOrdinal(a.origin?.deadline);
        const ordinalB = parseDeadlineOrdinal(b.origin?.deadline);
        if (ordinalA === null && ordinalB === null) return compareId(a, b);
        if (ordinalA === null) return 1;
        if (ordinalB === null) return -1;
        if (ordinalA !== ordinalB) return ordinalA - ordinalB;
        return compareId(a, b);
      });
    case 'latest':
    default:
      return list.sort((a, b) => {
        const diff = updatedTimeOf(b) - updatedTimeOf(a);
        return diff !== 0 ? diff : compareId(a, b);
      });
  }
}
