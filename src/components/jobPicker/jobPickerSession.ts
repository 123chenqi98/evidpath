/**
 * S58 选择器会话内存：最近选择（最多 5 个）与收藏岗位快捷入口。
 *
 * 纪律：只存模块级内存，刷新即失；不写 localStorage / sessionStorage，不新增任何存储键。
 * 跨模块切换（集群 ↔ 对比）共享同一份会话数据，但页面刷新后必然回到空态。
 */
import { mergeRecentJobIds, toggleIdInList } from './jobPickerModel';

let recentIds: string[] = [];
let favoriteIds: string[] = [];

/** 读取最近选择副本：调用方拿不到内部数组引用 */
export function readRecentJobIds(): string[] {
  return [...recentIds];
}

/** 记录一次真实选择，返回更新后的副本 */
export function rememberPickedJobs(ids: readonly string[]): string[] {
  recentIds = mergeRecentJobIds(recentIds, ids);
  return [...recentIds];
}

/** 读取收藏岗位副本 */
export function readFavoriteJobIds(): string[] {
  return [...favoriteIds];
}

/** 切换收藏态，返回更新后的副本 */
export function toggleFavoriteJobId(jobId: string): string[] {
  favoriteIds = toggleIdInList(favoriteIds, jobId);
  return [...favoriteIds];
}
