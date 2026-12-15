/**
 * S58 对比决策台已选集合模型（纯函数）。
 *
 * 口径变化：S18 的「仅非远程岗可对比」隔离已按 S58 任务书下线——
 * 真实招聘岗与夹具岗同权，任意 2–5 个岗位都可进入对比矩阵。
 * 纪律：不 import React / DOM / fetch / storage，node 环境可单测；不修改入参。
 */

/** 对比下限：少于 2 个不显示矩阵，改给明确的下一步 */
export const COMPARE_MIN = 2;

/** 对比上限：与选择器多选上限一致 */
export const COMPARE_MAX = 5;

/** 去重并保持首次出现顺序；空串与非字符串被丢弃 */
export function dedupeCompareIds(ids: readonly string[]): string[] {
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

/** 切换选择：已选则移除；未选且未达上限则追加；返回新数组 */
export function toggleCompareJob(
  selected: readonly string[],
  jobId: string,
  max: number = COMPARE_MAX,
): string[] {
  const list = dedupeCompareIds(selected);
  if (typeof jobId !== 'string' || jobId === '') return list;
  if (list.includes(jobId)) return list.filter((id) => id !== jobId);
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : COMPARE_MAX;
  if (list.length >= cap) return list;
  return [...list, jobId];
}

/** 单个移除：其余岗位顺序不变 */
export function removeCompareJob(selected: readonly string[], jobId: string): string[] {
  return dedupeCompareIds(selected).filter((id) => id !== jobId);
}

/** 发起对比的门禁：去重后数量落在 [min,max] 之间 */
export function canCompare(
  selected: readonly string[],
  min: number = COMPARE_MIN,
  max: number = COMPARE_MAX,
): boolean {
  const count = dedupeCompareIds(selected).length;
  return count >= min && count <= max;
}

/** 选择区提示文案：覆盖 0 / 不足 / 可对比 / 超限四态 */
export function buildCompareHint(
  count: number,
  min: number = COMPARE_MIN,
  max: number = COMPARE_MAX,
): string {
  if (count === 0) return `请先添加至少 ${min} 个岗位再发起对比`;
  if (count < min) return `再添加 ${min - count} 个岗位即可生成对比矩阵（当前 ${count}/${max}）`;
  if (count > max) return `最多选择 ${max} 个岗位，请移除 ${count - max} 个（当前 ${count} 个）`;
  return `已满足对比条件（${count}/${max}），矩阵随选择实时更新`;
}
