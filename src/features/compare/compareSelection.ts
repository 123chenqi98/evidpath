// S18 对比决策台选择模型纯函数：承接原 compareDesk 内联的选中/门禁/提示/分组逻辑。
// 纯函数铁律：不 import React/DOM/fetch，不碰 localStorage；岗位判定只接收普通对象参数，node 环境可单测。
// 引擎可选口径与 S17 决策集群一致：origin 缺失或 kind !== 'remote' 的岗位才能进入对比引擎。
// min/max 由组件层从模块顶部常量注入，本模块内不硬编码 2/5 等魔法数字。

/** 引擎可选 = 非远程岗（origin 缺失或 kind!=='remote'）；与 S17 集群口径一致 */
export function isEngineEligible(job: { origin?: { kind?: string } }): boolean {
  return !job.origin || job.origin.kind !== 'remote';
}

/** 切换选择：不可选岗位返回同一 Set 引用；已选则移除、未选且未超上限则加入 */
export function toggleSelection(
  selected: ReadonlySet<string>,
  jobId: string,
  eligible: boolean,
  max: number,
): Set<string> {
  // 远程岗等不可选 id：原样返回同一引用，selected 集合永不收录
  if (!eligible) return selected as Set<string>;
  if (selected.has(jobId)) {
    const next = new Set(selected);
    next.delete(jobId);
    return next;
  }
  // 达上限后拒绝新增，返回同一引用
  if (selected.size >= max) return selected as Set<string>;
  const next = new Set(selected);
  next.add(jobId);
  return next;
}

/** 提交门禁：去重后数量落在 [min,max] 且全部 eligible */
export function canSubmit(
  selected: ReadonlySet<string>,
  eligibleIds: ReadonlySet<string>,
  min: number,
  max: number,
): boolean {
  if (selected.size < min || selected.size > max) return false;
  for (const jobId of selected) {
    if (!eligibleIds.has(jobId)) return false;
  }
  return true;
}

/** 提示文案纯函数：覆盖 0 / 不足 / 超限 / 可提交四态，文案在函数内集中声明 */
export function buildCompareHint(count: number, min: number, max: number): string {
  if (count === 0) return `请勾选至少 ${min} 个岗位再发起对比`;
  if (count < min) return `再选至少 ${min - count} 个岗位（当前 ${count}/${max}）`;
  if (count > max) return `最多选择 ${max} 个岗位，请取消 ${count - max} 个（当前 ${count} 个）`;
  return `已满足发起条件（${count}/${max}），可生成对比`;
}

/** 从岗位目录拆出可选/不可选两组，保持目录原顺序（用于渲染分组与计数） */
export function partitionJobs<T extends { id: string }>(
  jobs: T[],
  eligibleIds: ReadonlySet<string>,
): { eligible: T[]; remote: T[] } {
  const eligible: T[] = [];
  const remote: T[] = [];
  jobs.forEach((job) => {
    if (eligibleIds.has(job.id)) eligible.push(job);
    else remote.push(job);
  });
  return { eligible, remote };
}
