// S16 岗位聚合目录：带 TTL 的内存缓存（非持久化），范式对齐 S15 candidateStore——
// 闭包持有内存态、getter 返回 clone 隔离、进程重启即失；首次请求懒拉远程并缓存 snapshotAt，
// 不写文件、不引数据库；出站失败显式标 degraded 并回退种子，HTTP 恒 200（D5）。
// TTL 时钟与 ISO 时钟均可注入：模块自身不引用 Date/Math.random，测试不依赖真实时间。
import {
  fetchRemoteJobs,
  REMOTE_SOURCE_LABEL,
} from './aiJobAdapter.js';
import {
  buildSources,
  decorateSeedJobs,
  findJobById,
  mergeCatalogItems,
} from './sourceRegistry.js';

export const CATALOG_TTL_MS = 5 * 60 * 1000;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 远程刷新失败：携带机器可读 degradeReason，由 getCatalog 统一收敛为降级信封 */
export class CatalogRefreshError extends Error {
  constructor(reason) {
    super(`ai-job catalog refresh failed: ${reason}`);
    this.name = 'CatalogRefreshError';
    this.code = reason;
  }
}

/**
 * @param {object} opts
 * @param {object[]} opts.seedJobs   data/jobs.json 只读种子
 * @param {Function} [opts.fetchRemote]  远程拉取函数（默认适配器实现，测试注入假函数）
 * @param {number} [opts.ttlMs]      目录缓存 TTL，默认 5 分钟
 * @param {Function} [opts.now]      毫秒时钟（生产由 index.js 注入 Date.now）
 * @param {Function} [opts.isoNow]   ISO 时间戳时钟（远程未给 snapshotAt 时补抓取时刻）
 * @param {string} [opts.remoteLabel]
 */
export function createJobCatalog(opts = {}) {
  const seedItems = decorateSeedJobs(opts.seedJobs ?? []);
  const ttlMs = opts.ttlMs ?? CATALOG_TTL_MS;
  const now = opts.now ?? (() => 0);
  const isoNow = opts.isoNow ?? (() => '1970-01-01T00:00:00.000Z');
  const remoteLabel = opts.remoteLabel ?? REMOTE_SOURCE_LABEL;
  const fetchRemote = opts.fetchRemote ?? fetchRemoteJobs;

  // cache: { items, snapshotAt, fetchedAt, hasMore, pageToken, sourceLabel } | null
  let cache = null;
  let inflight = null;

  function buildEnvelope(remoteState, degraded, degradeReason) {
    const remoteItems = remoteState ? remoteState.items : [];
    const items = mergeCatalogItems(seedItems, remoteItems);
    return {
      source: 'aggregated_catalog',
      snapshotAt: remoteState ? remoteState.snapshotAt : null,
      degraded,
      degradeReason,
      hasMore: remoteState ? remoteState.hasMore : false,
      pageToken: remoteState ? remoteState.pageToken : null,
      count: items.length,
      sources: buildSources(seedItems.length, remoteItems, remoteState?.sourceLabel ?? remoteLabel),
      ...(remoteState?.catalogMode ? { catalogMode: remoteState.catalogMode } : {}),
      items,
    };
  }

  /** 启动态信封：仅种子、零出站、degraded=false；进程启动即可用 */
  function getStartupCatalog() {
    return clone(buildEnvelope(null, false, null));
  }

  async function refresh() {
    const result = await fetchRemote({});
    if (!result.ok) throw new CatalogRefreshError(result.reason);
    cache = {
      items: clone(result.items),
      // 远程信封未带 snapshotAt（实测如此）时，用注入时钟补抓取时刻，不伪造远程时间
      snapshotAt: result.snapshotAt ?? isoNow(),
      fetchedAt: now(),
      hasMore: result.hasMore ?? false,
      pageToken: result.pageToken ?? null,
      sourceLabel: result.sourceLabel ?? remoteLabel,
      catalogMode: result.catalogMode ?? null,
    };
  }

  /**
   * 聚合目录主入口：TTL 内直回缓存；过期重新拉取，并发请求复用同一 in-flight Promise；
   * 拉取失败时——曾成功过则回旧缓存并标 degraded，从未成功则回种子-only。永不抛错。
   */
  async function getCatalog() {
    try {
      if (cache && now() - cache.fetchedAt < ttlMs) {
        return clone(buildEnvelope(cache, false, null));
      }
      if (!inflight) inflight = refresh();
      try {
        await inflight;
      } finally {
        inflight = null;
      }
      return clone(buildEnvelope(cache, false, null));
    } catch (err) {
      const reason =
        err instanceof CatalogRefreshError ? err.code : 'aijob_unreachable';
      return clone(buildEnvelope(cache, true, reason));
    }
  }

  /** 在合并目录中查岗（含远程 id）；未命中返回 null。会先确保目录完成一次加载尝试 */
  async function findJob(id) {
    const catalog = await getCatalog();
    const hit = findJobById(catalog.items, id);
    return hit ? clone(hit) : null;
  }

  return { getStartupCatalog, getCatalog, findJob };
}
