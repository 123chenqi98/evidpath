// S16 来源注册表：本地种子来源 + ai-job 远程来源的元数据与目录装配。
// 全部为纯函数：无 IO、无时钟、无随机；不修改入参，种子经 clone 后再挂 origin，杜绝污染只读种子。

export const SEED_KIND = 'seed';
export const REMOTE_KIND = 'remote';
// 仅用于测试 fixture 装配，运行时不注入任何种子岗，因此该标签不会出现在接口响应里
export const SEED_SOURCE_LABEL = '本地测试种子';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * 种子岗装配：保留既有 source 字段（两类标注并存），补 seed origin。
 * 克隆后再挂载，保证 data/jobs.json 读入的只读对象引用不被改写。
 */
export function decorateSeedJobs(seedJobs) {
  return clone(seedJobs ?? []).map((job) => ({
    ...job,
    origin: { kind: SEED_KIND, sourceLabel: SEED_SOURCE_LABEL },
  }));
}

/** 来源计数：种子/远程任一为 0 时不列出该项，避免响应里出现「0 条」的占位来源 */
export function buildSources(seedCount, remoteJobs, remoteLabel) {
  const sources = [];
  if (Number(seedCount) > 0) {
    sources.push({ kind: SEED_KIND, label: SEED_SOURCE_LABEL, count: seedCount });
  }
  if (Array.isArray(remoteJobs) && remoteJobs.length > 0) {
    sources.push({ kind: REMOTE_KIND, label: remoteLabel, count: remoteJobs.length });
  }
  return sources;
}

/**
 * 目录合并：远程校招岗在前、种子岗在后；按 id 去重（命名空间隔离下理论无碰撞，
 * 去重仅作防御），先出现者胜，保证远程顺序不被种子打乱。
 */
export function mergeCatalogItems(seedItems, remoteItems) {
  const merged = [];
  const seen = new Set();
  for (const job of [...(remoteItems ?? []), ...(seedItems ?? [])]) {
    if (seen.has(job.id)) continue;
    seen.add(job.id);
    merged.push(job);
  }
  return merged;
}

/** 目录内按 id 查找，未命中返回 null */
export function findJobById(items, id) {
  return (items ?? []).find((job) => job.id === id) ?? null;
}
