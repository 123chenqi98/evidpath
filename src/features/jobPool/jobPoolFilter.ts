/**
 * S57 岗位池八维筛选模型（纯函数）。
 *
 * 维度：关键词 / 城市（多选 OR）/ 学历 / 本科可投 / 招聘类型 / 方向 /
 * 行业 / 企业性质 / 有投递外链 / 届别；外加排序键（排序模型见 jobSort）。
 *
 * 与旧 filters.ts 的关系：旧模型 city 为单字符串且被既有测试锁定，本模块
 * 使用独立的新状态结构与迁移函数，旧模块保留不动。
 */
import type { EducationLevel, Job } from '@/types';
import { EDUCATION_ORDER, splitCities, tokenizeKeyword } from './filters';
import { CITY_SELECT_MAX, normalizeSelectedCities } from './cityPickerModel';
import { DEFAULT_SORT, type SortKey } from './jobSort';

export const POOL_FILTER_VERSION = 2;

export type CohortBucket = '' | '2027' | 'unlimited' | 'other';

export interface PoolFilterState {
  version: typeof POOL_FILTER_VERSION;
  keyword: string;
  /** 多选城市，命中任一即保留（OR）。 */
  cities: string[];
  education: '' | EducationLevel | '未注明';
  /** 本科可投快捷口径：大专 + 本科，不含未注明/硕士/博士。 */
  bachelorOnly: boolean;
  /** 招聘类型：具体值（秋招/提前批/春招/日常实习…）或聚合值「实习」。 */
  recruitType: string;
  direction: string;
  industry: string;
  companyNature: string;
  hasApplyUrl: boolean;
  cohort: CohortBucket;
  sort: SortKey;
}

export const DEFAULT_POOL_FILTER: PoolFilterState = {
  version: POOL_FILTER_VERSION,
  keyword: '',
  cities: [],
  education: '',
  bachelorOnly: false,
  recruitType: '',
  direction: '',
  industry: '',
  companyNature: '',
  hasApplyUrl: false,
  cohort: '',
  sort: DEFAULT_SORT,
};

const COHORT_VALUES = ['', '2027', 'unlimited', 'other'] as const;
const SORT_VALUES = ['latest', 'educationAsc', 'companyName', 'deadlineNear'] as const;

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const text = asTrimmedString(value);
  return (allowed as readonly string[]).includes(text) ? (text as T) : fallback;
}

/**
 * 旧 sessionStorage 键 `evidpath.jobPool.filter` 的容错迁移：
 * - 旧版 city:string → cities:string[]；
 * - 缺字段补默认；脏枚举值回落默认；
 * - 任何非对象/异常输入返回完整默认状态（JSON 解析失败由组件层 try/catch）。
 */
export function migratePoolFilter(raw: unknown): PoolFilterState {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_POOL_FILTER, cities: [] };
  const source = raw as Record<string, unknown>;

  let cities = normalizeSelectedCities(source.cities);
  if (cities.length === 0) {
    // 旧版单城市字段。
    const legacyCity = asTrimmedString(source.city).trim();
    if (legacyCity) cities = [legacyCity].slice(0, CITY_SELECT_MAX);
  }

  return {
    version: POOL_FILTER_VERSION,
    keyword: asTrimmedString(source.keyword),
    cities,
    education: pickEnum(source.education, ['', ...EDUCATION_ORDER, '未注明'], ''),
    bachelorOnly: source.bachelorOnly === true,
    recruitType: asTrimmedString(source.recruitType),
    direction: asTrimmedString(source.direction),
    industry: asTrimmedString(source.industry),
    companyNature: asTrimmedString(source.companyNature),
    hasApplyUrl: source.hasApplyUrl === true,
    cohort: pickEnum(source.cohort, COHORT_VALUES, ''),
    sort: pickEnum(source.sort, SORT_VALUES, DEFAULT_SORT),
  };
}

/** 届别 27 届口径，与服务端 catalogStats.isCohort2027 保持一致（含「2027」或「27」）。 */
export function isCohort2027Text(cohort: unknown): boolean {
  const text = asTrimmedString(cohort);
  return text.includes('2027') || text.includes('27');
}

export function isCohortUnlimitedText(cohort: unknown): boolean {
  return asTrimmedString(cohort).includes('不限');
}

/** 清洗行业/性质原文里的零宽字符与首尾空白。 */
export function cleanOriginToken(raw: unknown): string {
  return asTrimmedString(raw)
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .trim();
}

/**
 * 拆分 origin.industry / origin.companyNature 这类多值原文。
 * 分隔符含顿号/逗号/分号以及斜杠——行业原文常见「IT/互联网/游戏」层级链，
 * 斜杠两侧同样是独立原子行业；拆出后按精确原子匹配（与城市同模式）。
 */
export function splitOriginMultiValue(raw: unknown): string[] {
  const text = cleanOriginToken(raw);
  if (!text) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const piece of text.split(/[、,，;；/／]+/)) {
    const token = piece.trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    result.push(token);
  }
  return result;
}

/**
 * 企业性质同义归并（仅用于筛选项聚合，不修改岗位数据）：
 * 民企/民营企业 → 民企；央国企/国央企/国企/央企 → 央国企；
 * 外企/外资/中外合资/港澳台 → 外企；其余保留原词。
 */
export function canonicalizeNatureToken(token: string): string {
  const text = token.trim();
  if (!text) return '';
  if (/央国企|国央企|央企|国企/.test(text)) return '央国企';
  if (/民营|民企/.test(text)) return '民企';
  if (/外企|外资|外商|合资|港澳台/.test(text)) return '外企';
  return text;
}

export interface PoolFilterOptions {
  cities: string[];
  educations: EducationLevel[];
  recruitTypes: string[];
  directions: string[];
  industries: string[];
  companyNatures: string[];
}

function countTokens(
  jobs: readonly Job[],
  read: (job: Job) => string[],
  canonical?: (token: string) => string,
): { token: string; count: number; firstIndex: number }[] {
  const counts = new Map<string, { count: number; firstIndex: number }>();
  jobs.forEach((job, index) => {
    const tokens = read(job);
    for (const rawToken of tokens) {
      const token = canonical ? canonical(rawToken) : rawToken;
      if (!token) continue;
      const existing = counts.get(token);
      if (existing) existing.count += 1;
      else counts.set(token, { count: 1, firstIndex: index });
    }
  });
  return [...counts.entries()]
    .map(([token, meta]) => ({ token, ...meta }))
    .sort((a, b) => b.count - a.count || a.firstIndex - b.firstIndex);
}

/** 从真实岗位集合构建各维度可选项；城市复用既有原子拆分逻辑。 */
export function buildPoolFilterOptions(jobs: readonly Job[]): PoolFilterOptions {
  const list = Array.isArray(jobs) ? jobs : [];

  const citySet = new Set<string>();
  for (const job of list) {
    for (const city of splitCities(job.city)) citySet.add(city);
  }
  const cities = [...citySet].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const educations = EDUCATION_ORDER.filter((level) => list.some((job) => job.educationRequired === level));

  // 招聘类型：优先展示任务书要求的大类/常见子类，再补充数据中出现的其他原值。
  const presentRecruitTypes = new Set(
    list.map((job) => job.recruitType).filter((value): value is string => Boolean(value)),
  );
  const preferredRecruitTypes = ['秋招', '提前批', '春招', '实习', '日常实习', '暑期实习', '寒假实习', '转正实习'];
  const recruitTypes: string[] = [];
  for (const preferred of preferredRecruitTypes) {
    if (preferred === '实习') {
      if ([...presentRecruitTypes].some((value) => value.includes('实习'))) recruitTypes.push('实习');
    } else if (presentRecruitTypes.has(preferred)) {
      recruitTypes.push(preferred);
    }
  }
  for (const value of [...presentRecruitTypes].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))) {
    if (value !== '实习' && !recruitTypes.includes(value)) recruitTypes.push(value);
  }

  const directionCounts = countTokens(list, (job) => [job.direction].filter(Boolean));
  const directions = directionCounts.map((item) => item.token);

  const industryCounts = countTokens(list, (job) => splitOriginMultiValue(job.origin?.industry));
  const industries = industryCounts.map((item) => item.token);

  const natureCounts = countTokens(
    list,
    (job) => splitOriginMultiValue(job.origin?.companyNature),
    canonicalizeNatureToken,
  );
  const companyNatures = natureCounts.map((item) => item.token);

  return { cities, educations, recruitTypes, directions, industries, companyNatures };
}

function matchesKeyword(job: Job, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = [
    job.company,
    job.title,
    job.city,
    job.direction,
    ...job.requiredSkills,
  ]
    .filter(Boolean)
    .join(' ');
  return tokens.every((token) => haystack.toLowerCase().includes(token.toLowerCase()));
}

/** 八维筛选主入口；返回新数组。 */
export function filterPoolJobs(jobs: readonly Job[], filter: PoolFilterState): Job[] {
  const list = Array.isArray(jobs) ? jobs : [];
  const state = migratePoolFilter(filter);
  const keywords = tokenizeKeyword(state.keyword);
  const citySet = new Set(state.cities);

  return list.filter((job) => {
    if (citySet.size > 0) {
      const jobCities = splitCities(job.city);
      let cityHit = false;
      for (const city of citySet) {
        if (jobCities.includes(city)) {
          cityHit = true;
          break;
        }
      }
      if (!cityHit) return false;
    }

    if (state.education && job.educationRequired !== state.education) return false;

    if (state.bachelorOnly) {
      // 大专 / 本科可投；未注明与硕博不纳入，避免把未知门槛当作可投。
      const rank = job.educationRequired === '大专' ? 0 : job.educationRequired === '本科' ? 1 : -1;
      if (rank < 0) return false;
    }

    if (state.recruitType) {
      if (state.recruitType === '实习') {
        if (!job.recruitType.includes('实习')) return false;
      } else if (job.recruitType !== state.recruitType) {
        return false;
      }
    }

    if (state.direction && job.direction !== state.direction) return false;

    if (state.industry) {
      const industries = splitOriginMultiValue(job.origin?.industry);
      if (!industries.includes(state.industry)) return false;
    }

    if (state.companyNature) {
      const natures = splitOriginMultiValue(job.origin?.companyNature).map(canonicalizeNatureToken);
      if (!natures.includes(state.companyNature)) return false;
    }

    if (state.hasApplyUrl && cleanOriginToken(job.origin?.applyUrl) === '') return false;

    if (state.cohort) {
      const cohort = job.cohortRequired ?? '';
      if (state.cohort === '2027' && !isCohort2027Text(cohort)) return false;
      if (state.cohort === 'unlimited' && !isCohortUnlimitedText(cohort)) return false;
      if (
        state.cohort === 'other' &&
        (isCohort2027Text(cohort) || isCohortUnlimitedText(cohort))
      ) {
        return false;
      }
    }

    return matchesKeyword(job, keywords);
  });
}

export interface PoolFilterChip {
  id: string;
  dimension: string;
  label: string;
}

/** 已生效条件 chips，城市每个原子城市独立一枚，便于单独移除。 */
export function buildPoolFilterChips(filter: PoolFilterState): PoolFilterChip[] {
  const state = migratePoolFilter(filter);
  const chips: PoolFilterChip[] = [];
  if (state.keyword.trim()) {
    chips.push({ id: 'keyword', dimension: '关键词', label: state.keyword.trim() });
  }
  for (const city of state.cities) {
    chips.push({ id: `city:${city}`, dimension: '城市', label: city });
  }
  if (state.education) {
    chips.push({ id: 'education', dimension: '学历', label: state.education });
  }
  if (state.bachelorOnly) {
    chips.push({ id: 'bachelorOnly', dimension: '学历', label: '本科可投（大专/本科）' });
  }
  if (state.recruitType) {
    chips.push({ id: 'recruitType', dimension: '招聘类型', label: state.recruitType });
  }
  if (state.direction) {
    chips.push({ id: 'direction', dimension: '方向', label: state.direction });
  }
  if (state.industry) {
    chips.push({ id: 'industry', dimension: '行业', label: state.industry });
  }
  if (state.companyNature) {
    chips.push({ id: 'companyNature', dimension: '企业性质', label: state.companyNature });
  }
  if (state.hasApplyUrl) {
    chips.push({ id: 'hasApplyUrl', dimension: '投递外链', label: '仅看有外链' });
  }
  if (state.cohort) {
    const cohortLabel =
      state.cohort === '2027' ? '27 届' : state.cohort === 'unlimited' ? '届别不限' : '其他届别';
    chips.push({ id: 'cohort', dimension: '届别', label: cohortLabel });
  }
  return chips;
}

/** 按 chip id 移除单个条件；城市 chip 只移除对应城市。 */
export function removePoolCondition(filter: PoolFilterState, chipId: string): PoolFilterState {
  const next = migratePoolFilter(filter);
  if (chipId === 'keyword') next.keyword = '';
  else if (chipId.startsWith('city:')) {
    const city = chipId.slice('city:'.length);
    next.cities = next.cities.filter((item) => item !== city);
  } else if (chipId === 'education') next.education = '';
  else if (chipId === 'bachelorOnly') next.bachelorOnly = false;
  else if (chipId === 'recruitType') next.recruitType = '';
  else if (chipId === 'direction') next.direction = '';
  else if (chipId === 'industry') next.industry = '';
  else if (chipId === 'companyNature') next.companyNature = '';
  else if (chipId === 'hasApplyUrl') next.hasApplyUrl = false;
  else if (chipId === 'cohort') next.cohort = '';
  return next;
}

export function hasActivePoolFilter(filter: PoolFilterState): boolean {
  const state = migratePoolFilter(filter);
  return (
    state.keyword.trim() !== '' ||
    state.cities.length > 0 ||
    state.education !== '' ||
    state.bachelorOnly ||
    state.recruitType !== '' ||
    state.direction !== '' ||
    state.industry !== '' ||
    state.companyNature !== '' ||
    state.hasApplyUrl ||
    state.cohort !== ''
  );
}

/** 汇总当前过窄条件的人话描述，用于空态说明。 */
export function describeActivePoolFilters(filter: PoolFilterState): string[] {
  const state = migratePoolFilter(filter);
  const parts: string[] = [];
  if (state.keyword.trim()) parts.push(`关键词「${state.keyword.trim()}」`);
  if (state.cities.length > 0) parts.push(`城市「${state.cities.join('、')}」`);
  if (state.education) parts.push(`学历「${state.education}」`);
  if (state.bachelorOnly) parts.push('本科可投（大专/本科）');
  if (state.recruitType) parts.push(`招聘类型「${state.recruitType}」`);
  if (state.direction) parts.push(`方向「${state.direction}」`);
  if (state.industry) parts.push(`行业「${state.industry}」`);
  if (state.companyNature) parts.push(`企业性质「${state.companyNature}」`);
  if (state.hasApplyUrl) parts.push('仅有投递外链');
  if (state.cohort) {
    parts.push(
      `届别「${state.cohort === '2027' ? '27 届' : state.cohort === 'unlimited' ? '不限' : '其他'}」`,
    );
  }
  return parts;
}

export interface PoolEmptyMessage {
  title: string;
  description: string;
}

/** 空态文案：明确指出是哪类条件过窄，而不是笼统说「暂无数据」。 */
export function buildPoolEmptyMessage(filter: PoolFilterState): PoolEmptyMessage {
  const parts = describeActivePoolFilters(filter);
  if (parts.length === 0) {
    return {
      title: '当前没有可展示的岗位',
      description: '岗位数据暂时为空，请稍后重试或检查数据来源是否已同步。',
    };
  }
  return {
    title: '当前条件过窄，没有匹配岗位',
    description: `已生效条件：${parts.join('、')}。可以清除全部条件，或先放宽到「本科可投」范围。`,
  };
}
