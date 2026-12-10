// S24 岗位池表格化视图模型：纯函数/纯数据模块，node 环境可直接单测。
// 纪律：
// 1. 仅 import type 与 filters 的只读常量 EDUCATION_ORDER，不 import React/DOM/fetch/storage，不触网、不碰存储。
// 2. 只读入参，不修改原 Job 与原数组；技能截断走 slice 生成新数组，杜绝污染源数据。
// 3. 所有计数零值兜底，严禁 NaN/undefined；分页对负数/NaN/Infinity/超大值统一安全钳制，不伪造服务端总数。
import type { Job } from '@/types';
import { EDUCATION_ORDER } from './filters';

/** 对标 ai-job /jobs：每页固定 20 条；分页为前端纯切片，不新增后端接口 */
export const PAGE_SIZE = 20;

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
  /** origin.kind === 'remote'；远程岗不进 match/集群引擎，行内只给外链 */
  isRemote: boolean;
  applyUrl: string | null;
  announcementUrl: string | null;
}

/** 顶部统计条三项计数，同输入同输出，空数组三项全 0 */
export interface JobTableStats {
  /** 在招岗位总数 = jobs.length */
  total: number;
  /** 27 届岗位数（届别命中 2027 毕业届别） */
  cohort2027: number;
  /** 本科起可投数（学历序位 ≤ 本科） */
  bachelorReachable: number;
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
    const educationIndex = EDUCATION_ORDER.indexOf(job?.educationRequired);
    // 序位合法且 ≤ 本科：大专(0)/本科(1) 计入，硕士(2)/博士(3) 不计入；未知学历(-1) 不臆断计入
    if (educationIndex >= 0 && educationIndex <= BACHELOR_INDEX) {
      bachelorReachable += 1;
    }
  }

  return { total: list.length, cohort2027, bachelorReachable };
}

/** 把 Job 映射为表格行视图模型；只读入参，不改原对象与原数组 */
export function buildJobRow(job: Job): JobTableRow {
  const origin = job.origin;
  const rawDeadline = origin?.deadline;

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
    deadline: rawDeadline ? rawDeadline : MISSING_DEADLINE,
    isRemote: origin?.kind === 'remote',
    applyUrl: origin?.applyUrl ?? null,
    announcementUrl: origin?.announcementUrl ?? null,
  };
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
