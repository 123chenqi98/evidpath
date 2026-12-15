/**
 * S58 决策模块通用岗位选择器纯函数模型。
 *
 * 纪律：
 * 1. 不 import React / DOM / fetch / storage，node 环境可直接单测；
 * 2. 只读入参，不修改原岗位数组；
 * 3. 关键词与四个快筛复用岗位池 S57 的纯函数口径，选择器与岗位池命中结果保持一致。
 */
import type { EducationLevel, Job } from '@/types';
import { buildJobRow } from '@/features/jobPool/jobTableModel';
import {
  DEFAULT_POOL_FILTER,
  buildPoolFilterOptions,
  filterPoolJobs,
  type PoolFilterState,
} from '@/features/jobPool/jobPoolFilter';

/** 选择器每页固定 50 条：绝不一次渲染上万节点 */
export const PICKER_PAGE_SIZE = 50;

/** 最近选择只留 5 个（内存态，刷新即失） */
export const PICKER_RECENT_LIMIT = 5;

/** 对比多选上限，与对比决策台 2–5 口径一致 */
export const PICKER_SELECTION_MAX = 5;

export interface JobPickerFilter {
  keyword: string;
  /** 单选城市；空串表示全部 */
  city: string;
  education: '' | EducationLevel | '未注明';
  recruitType: string;
  direction: string;
}

export const EMPTY_PICKER_FILTER: JobPickerFilter = {
  keyword: '',
  city: '',
  education: '',
  recruitType: '',
  direction: '',
};

export interface JobPickerOptions {
  cities: string[];
  educations: string[];
  recruitTypes: string[];
  directions: string[];
}

export interface JobPickerPage {
  items: Job[];
  page: number;
  pageSize: number;
  totalPages: number;
  total: number;
}

function toPoolFilter(filter: JobPickerFilter): PoolFilterState {
  return {
    ...DEFAULT_POOL_FILTER,
    keyword: typeof filter?.keyword === 'string' ? filter.keyword : '',
    cities: filter?.city ? [filter.city] : [],
    education: filter?.education ?? '',
    recruitType: typeof filter?.recruitType === 'string' ? filter.recruitType : '',
    direction: typeof filter?.direction === 'string' ? filter.direction : '',
  };
}

/** 关键词 + 四个快筛的单一过滤入口；空条件原样返回目录顺序 */
export function filterPickerJobs(jobs: readonly Job[], filter: JobPickerFilter): Job[] {
  const list = Array.isArray(jobs) ? jobs : [];
  return filterPoolJobs(list, toPoolFilter(filter));
}

/** 四个快筛的可选项：城市/学历/招聘类型/方向，全部来自当前真实目录 */
export function buildPickerOptions(jobs: readonly Job[]): JobPickerOptions {
  const options = buildPoolFilterOptions(jobs);
  return {
    cities: options.cities,
    educations: [...options.educations],
    recruitTypes: options.recruitTypes,
    directions: options.directions,
  };
}

/**
 * 前端纯分页切片（1-based 页码），语义与岗位池 paginateRows 一致：
 * NaN → 第 1 页；±Infinity → 末页；负数/零 → 第 1 页；超大值 → 末页钳制。
 */
export function paginatePickerJobs(
  jobs: readonly Job[],
  page: number,
  pageSize: number = PICKER_PAGE_SIZE,
): JobPickerPage {
  const list = Array.isArray(jobs) ? jobs : [];
  const total = list.length;
  const size =
    Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : PICKER_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(total / size));

  let target = Number(page);
  if (Number.isNaN(target)) target = 1;
  if (!Number.isFinite(target)) target = totalPages;
  target = Math.floor(target);
  if (target < 1) target = 1;
  const safePage = Math.min(target, totalPages);

  const start = (safePage - 1) * size;
  return {
    items: list.slice(start, start + size),
    page: safePage,
    pageSize: size,
    totalPages,
    total,
  };
}

/** 去重并保持首次出现顺序，丢弃空串与非字符串 */
function dedupeIds(ids: readonly string[]): string[] {
  const list = Array.isArray(ids) ? ids : [];
  const seen = new Set<string>();
  const next: string[] = [];
  for (const id of list) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

/** 多选草稿：已选则移除；未选且未达上限则追加；返回新数组，不修改入参 */
export function togglePickerDraft(
  selected: readonly string[],
  jobId: string,
  max: number = PICKER_SELECTION_MAX,
): string[] {
  const list = dedupeIds(selected);
  if (typeof jobId !== 'string' || jobId === '') return list;
  if (list.includes(jobId)) return list.filter((id) => id !== jobId);
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : PICKER_SELECTION_MAX;
  if (list.length >= cap) return list;
  return [...list, jobId];
}

/** 单个移除：返回新数组；未选中时内容不变 */
export function removePickerDraft(selected: readonly string[], jobId: string): string[] {
  return dedupeIds(selected).filter((id) => id !== jobId);
}

/**
 * 最近选择去重排序：本次确认的岗位按传入顺序排最前，其余历史选择依次后移，
 * 重复 id 只保留首次出现，最终截断到 max（默认 5）。
 */
export function mergeRecentJobIds(
  recents: readonly string[],
  ids: readonly string[],
  max: number = PICKER_RECENT_LIMIT,
): string[] {
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : PICKER_RECENT_LIMIT;
  const next: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== 'string' || value === '') return;
    if (next.includes(value)) return;
    if (next.length >= cap) return;
    next.push(value);
  };
  (Array.isArray(ids) ? ids : []).forEach(push);
  (Array.isArray(recents) ? recents : []).forEach(push);
  return next;
}

/** 收藏开关：返回新数组，不修改入参；空 id 原样返回 */
export function toggleIdInList(ids: readonly string[], jobId: string): string[] {
  const list = Array.isArray(ids) ? [...ids] : [];
  if (typeof jobId !== 'string' || jobId === '') return list;
  return list.includes(jobId) ? list.filter((id) => id !== jobId) : [...list, jobId];
}

/** 岗位长串压缩：首个职位名 + 「等 N 项」，N>1 才追加后缀 */
export function formatJobTitleSummary(headline: string, count: number): string {
  const text = typeof headline === 'string' ? headline.trim() : '';
  if (!text) return '未命名职位';
  return count > 1 ? `${text} 等 ${count} 项` : text;
}

/** 集群选岗条文案：公司 · 职位首项（等 N 项） · 城市 · 学历 */
export function formatPickerJobSummary(job: Job | null | undefined): string {
  if (!job) return '搜索并选择岗位';
  const row = buildJobRow(job);
  return [row.company, formatJobTitleSummary(row.titleHeadline, row.titleCount), row.city, row.education]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter((part) => part.length > 0)
    .join(' · ');
}
