// S16 岗位聚合目录测试：Vitest node 环境，注入假 fetchRemote 与假时钟，零真实网络、零真实时间依赖。
import { describe, expect, it, vi } from 'vitest';
import seedJobs from '../../../data/jobs.json';
import { createJobCatalog } from '../jobCatalog.js';

const ISO_NOW = '2026-12-09T08:00:00.000Z';
const REMOTE_LABEL = '实习面经看板';

function remoteJob(overrides = {}) {
  return {
    id: 'AJOB-rec001',
    company: '远程真实公司',
    title: '数据分析校招生',
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '27届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: '公司：远程真实公司；岗位：数据分析校招生',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: [],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: false, label: REMOTE_LABEL },
    origin: {
      kind: 'remote',
      sourceLabel: REMOTE_LABEL,
      applyUrl: 'https://example.com/apply',
      announcementUrl: null,
      deadline: null,
    },
    ...overrides,
  };
}

function successResult(overrides = {}) {
  return {
    ok: true,
    reason: null,
    sourceLabel: REMOTE_LABEL,
    snapshotAt: null,
    hasMore: true,
    pageToken: 'token-1',
    items: [remoteJob()],
    stats: { total: 20, internshipFiltered: 2, invalidDropped: 0, truncated: 0, kept: 1 },
    ...overrides,
  };
}

function createHarness(ttlMs = 1000) {
  let clock = 0;
  const fetchRemote = vi.fn(async () => successResult());
  const catalog = createJobCatalog({
    seedJobs,
    fetchRemote,
    ttlMs,
    now: () => clock,
    isoNow: () => ISO_NOW,
  });
  return {
    catalog,
    fetchRemote,
    advance: (ms) => {
      clock += ms;
    },
  };
}

describe('jobCatalog · 启动态与首次聚合', () => {
  it('启动态仅种子、degraded=false，且不触发出站请求', () => {
    const { catalog, fetchRemote } = createHarness();
    const startup = catalog.getStartupCatalog();
    expect(startup.degraded).toBe(false);
    expect(startup.degradeReason).toBeNull();
    expect(startup.count).toBe(seedJobs.length);
    expect(startup.sources).toEqual([
      { kind: 'seed', label: '虚构校招 JD 种子', count: seedJobs.length },
    ]);
    expect(startup.items.every((job) => job.origin?.kind === 'seed')).toBe(true);
    expect(fetchRemote).not.toHaveBeenCalled();
  });

  it('首次聚合成功后含远程岗、sources 计数正确、远程在前、snapshotAt 用注入时钟补齐', async () => {
    const { catalog, fetchRemote } = createHarness();
    const envelope = await catalog.getCatalog();
    expect(fetchRemote).toHaveBeenCalledTimes(1);
    expect(envelope.degraded).toBe(false);
    expect(envelope.snapshotAt).toBe(ISO_NOW);
    expect(envelope.hasMore).toBe(true);
    expect(envelope.pageToken).toBe('token-1');
    expect(envelope.count).toBe(seedJobs.length + 1);
    expect(envelope.items[0].id).toBe('AJOB-rec001');
    expect(envelope.sources).toEqual([
      { kind: 'seed', label: '虚构校招 JD 种子', count: seedJobs.length },
      { kind: 'remote', label: REMOTE_LABEL, count: 1 },
    ]);
  });

  it('远程自带 snapshotAt 时优先采用远程时间，不被本地时钟覆盖', async () => {
    const fetchRemote = vi.fn(async () =>
      successResult({ snapshotAt: '2026-12-08T12:00:00.000Z' }),
    );
    const catalog = createJobCatalog({
      seedJobs,
      fetchRemote,
      now: () => 0,
      isoNow: () => ISO_NOW,
    });
    const envelope = await catalog.getCatalog();
    expect(envelope.snapshotAt).toBe('2026-12-08T12:00:00.000Z');
  });
});

describe('jobCatalog · 降级与 TTL', () => {
  it('远程失败回退种子-only、degraded=true 且 getCatalog 不抛错、sources 不列 remote', async () => {
    const fetchRemote = vi.fn(async () => ({ ok: false, reason: 'aijob_timeout' }));
    const catalog = createJobCatalog({ seedJobs, fetchRemote, now: () => 0, isoNow: () => ISO_NOW });
    const envelope = await catalog.getCatalog();
    expect(envelope.degraded).toBe(true);
    expect(envelope.degradeReason).toBe('aijob_timeout');
    expect(envelope.count).toBe(seedJobs.length);
    expect(envelope.sources).toEqual([
      { kind: 'seed', label: '虚构校招 JD 种子', count: seedJobs.length },
    ]);
    expect(envelope.items.some((job) => job.id.startsWith('AJOB-'))).toBe(false);
  });

  it('TTL 内直回缓存不重复出站；过期后下次请求重新拉取', async () => {
    const { catalog, fetchRemote, advance } = createHarness(1000);
    await catalog.getCatalog();
    expect(fetchRemote).toHaveBeenCalledTimes(1);

    advance(999);
    await catalog.getCatalog();
    expect(fetchRemote).toHaveBeenCalledTimes(1);

    advance(2); // 累计 1001ms，越过 TTL
    await catalog.getCatalog();
    expect(fetchRemote).toHaveBeenCalledTimes(2);
  });

  it('并发 getCatalog 复用同一 in-flight Promise，只发一次请求', async () => {
    let resolveFetch;
    const fetchRemote = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const catalog = createJobCatalog({
      seedJobs,
      fetchRemote,
      now: () => 0,
      isoNow: () => ISO_NOW,
      ttlMs: 1000,
    });

    const first = catalog.getCatalog();
    const second = catalog.getCatalog();
    expect(fetchRemote).toHaveBeenCalledTimes(1);

    resolveFetch(successResult());
    const [a, b] = await Promise.all([first, second]);
    expect(fetchRemote).toHaveBeenCalledTimes(1);
    expect(a.count).toBe(seedJobs.length + 1);
    expect(b.count).toBe(seedJobs.length + 1);
  });

  it('曾成功缓存后刷新失败：返回旧缓存并标降级，不丢已得数据', async () => {
    const { catalog, fetchRemote, advance } = createHarness(1000);
    const first = await catalog.getCatalog();
    expect(first.degraded).toBe(false);
    expect(first.items.some((job) => job.id === 'AJOB-rec001')).toBe(true);

    advance(1001);
    fetchRemote.mockResolvedValueOnce({ ok: false, reason: 'aijob_unreachable' });
    const second = await catalog.getCatalog();
    expect(second.degraded).toBe(true);
    expect(second.degradeReason).toBe('aijob_unreachable');
    expect(second.items.some((job) => job.id === 'AJOB-rec001')).toBe(true);
    expect(second.sources).toContainEqual({ kind: 'remote', label: REMOTE_LABEL, count: 1 });
  });
});

describe('jobCatalog · 查找与克隆隔离', () => {
  it('findJob 在合并目录命中远程岗与种子岗，未命中返回 null', async () => {
    const { catalog } = createHarness();
    const remote = await catalog.findJob('AJOB-rec001');
    expect(remote).not.toBeNull();
    expect(remote.origin.kind).toBe('remote');

    const seed = await catalog.findJob(seedJobs[0].id);
    expect(seed).not.toBeNull();
    expect(seed.origin.kind).toBe('seed');

    const missing = await catalog.findJob('AJOB-not-exist');
    expect(missing).toBeNull();
  });

  it('getter 返回深拷贝：外部篡改返回值不污染缓存内的远程岗与种子', async () => {
    const { catalog } = createHarness();
    const first = await catalog.getCatalog();
    first.items[0].title = '被外部篡改';
    first.items.push({ id: 'fake' });

    const again = await catalog.getCatalog();
    expect(again.items[0].title).toBe(remoteJob().title);
    expect(again.items.some((job) => job.id === 'fake')).toBe(false);
  });
});
