// 岗位池五维筛选：纯函数，前端本地完成，不请求后端
import type { EducationLevel, Job } from '@/types';

export interface JobFilterState {
  keyword: string;
  city: string; // '' 表示全部
  education: string; // '' 表示全部
  direction: string; // '' 表示全部
  recruitType: string; // '' 表示全部
}

export const EMPTY_FILTER: JobFilterState = {
  keyword: '',
  city: '',
  education: '',
  direction: '',
  recruitType: '',
};

export const EDUCATION_ORDER: EducationLevel[] = ['大专', '本科', '硕士', '博士'];

/**
 * 城市原文的多值分隔符。远程岗位 city 可能以整串书写（实测形如「上海、杭州、嘉兴」），
 * 城市选项与筛选匹配统一按此拆分，杜绝把整串当成一个不可命中的城市。
 * 仅收录中文招聘信息中常见、且绝不会出现在城市名内部的标点，不拆裸空格。
 */
const CITY_DELIMITER_PATTERN = /[、，,/／；;]/;

/**
 * 特殊城市口径：不是具体城市、不可再拆，也不允许被子串模糊命中。
 * 选中这些值时，只与同样标注该口径的岗位做整词相等匹配。
 */
export const SPECIAL_CITY_LABELS: readonly string[] = ['全国多地', '海外', '境外'];

/**
 * 把单个岗位的 city 原文拆成原子城市列表：清洗（去首尾空白）、丢弃空段、去重并保持首次出现顺序。
 * 全国多地/海外等特殊口径整串保留；拆分后一律按整词相等匹配，不做 includes 模糊包含。
 * 城市选项构建与筛选匹配共用本函数，保证选项与命中口径严格一致。
 */
export function splitCities(rawCity: string): string[] {
  const text = typeof rawCity === 'string' ? rawCity.trim() : '';
  if (!text) return [];
  if (SPECIAL_CITY_LABELS.includes(text)) return [text];
  const tokens = text
    .split(CITY_DELIMITER_PATTERN)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  return [...new Set(tokens)];
}

/**
 * 跨岗位汇总城市选项：与筛选匹配共用 splitCities 同一拆分逻辑，再跨岗位去重并保持稳定顺序，
 * 保证每个选项都是可被精确命中的原子城市，不会再出现「上海、杭州、嘉兴」这类整串选项。
 */
export function collectCityOptions(cityValues: string[]): string[] {
  const seen = new Set<string>();
  const cities: string[] = [];
  for (const rawCity of cityValues) {
    for (const city of splitCities(rawCity)) {
      if (!seen.has(city)) {
        seen.add(city);
        cities.push(city);
      }
    }
  }
  return cities;
}

/**
 * S51 关键词分词：按空白（含全角空格）拆成多个检索条件，统一小写、去空、去重并保持顺序。
 * 单个关键词只产出一个词元，匹配口径与拆分前逐字一致（仍是子串包含、大小写不敏感）。
 */
export function tokenizeKeyword(rawKeyword: string): string[] {
  const text = typeof rawKeyword === 'string' ? rawKeyword.toLowerCase() : '';
  return [
    ...new Set(
      text
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token.length > 0),
    ),
  ];
}

export function filterJobs(jobs: Job[], filter: JobFilterState): Job[] {
  const keywordTokens = tokenizeKeyword(filter.keyword);
  return jobs.filter((job) => {
    // 城市按原子词整词相等匹配：多城岗（如「上海、杭州、嘉兴」）选任一城市都能命中，不做模糊包含
    if (filter.city && !splitCities(job.city).includes(filter.city)) return false;
    if (filter.education && job.educationRequired !== filter.education) return false;
    if (filter.direction && job.direction !== filter.direction) return false;
    if (filter.recruitType === '实习') {
      if (!job.recruitType.includes('实习')) return false;
    } else if (filter.recruitType && job.recruitType !== filter.recruitType) return false;
    if (keywordTokens.length > 0) {
      const haystack = [
        job.company,
        job.title,
        job.city,
        job.direction,
        ...job.requiredSkills,
        ...job.preferredSkills,
      ]
        .join(' ')
        .toLowerCase();
      // S51：多关键词（空格组合）按 AND 匹配，必须全部命中；单个关键词仍是原子串包含
      if (!keywordTokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  });
}

/** 从种子中提取筛选项（去重，保持稳定顺序） */
export function buildFilterOptions(jobs: Job[]) {
  const cities = collectCityOptions(jobs.map((job) => job.city));
  const directions = [...new Set(jobs.map((j) => j.direction))];
  const recruitTypes = [...new Set(jobs.map((j) => j.recruitType))];
  if (recruitTypes.some((type) => type.includes('实习')) && !recruitTypes.includes('实习')) recruitTypes.push('实习');
  const educations = EDUCATION_ORDER.filter((level) =>
    jobs.some((j) => j.educationRequired === level),
  );
  return { cities, directions, recruitTypes, educations };
}
