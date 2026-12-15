// S56 统计口径：官方统计与快照实测分列，文件缺失时降级为实测值并标 degraded。
import { describe, expect, it } from 'vitest';
import {
  CATALOG_DEFINITIONS,
  buildJobStatsEnvelope,
  countSnapshotStats,
  isCohort2027,
  loadOfficialStats,
  normalizeOfficialStats,
} from '../catalogStats.js';

const items = [
  { company: '甲公司', cohortRequired: '27届', educationRequired: '本科' },
  { company: '甲公司', cohortRequired: '2027 届', educationRequired: '大专' },
  { company: '乙公司', cohortRequired: '26届', educationRequired: '硕士' },
  { company: '丙公司', cohortRequired: '', educationRequired: '未注明' },
];

const official = {
  sourceLabel: '27届网申汇总表',
  snapshotRev: 435,
  snapshotAt: '2026-12-13T16:34:14.131Z',
  companies: 12355,
  positions: 49286,
  definitions: CATALOG_DEFINITIONS,
};

describe('countSnapshotStats · 快照实测口径', () => {
  it('可浏览记录数、27 届命中数、本科起可投数与去重公司数', () => {
    const stats = countSnapshotStats(items);
    expect(stats.browsableRecords).toBe(4);
    expect(stats.campus2027).toBe(2);
    // 只有大专/本科计入；硕士与「未注明」都不臆断计入
    expect(stats.bachelorReachable).toBe(2);
    expect(stats.distinctCompanies).toBe(3);
  });

  it('空数组与非数组入参一律返回全 0，不产生 NaN', () => {
    const empty = countSnapshotStats([]);
    expect(empty).toEqual({
      browsableRecords: 0,
      campus2027: 0,
      bachelorReachable: 0,
      distinctCompanies: 0,
    });
    expect(countSnapshotStats(null).browsableRecords).toBe(0);
  });

  it('27 届口径同时覆盖「2027」与「27届」两种写法', () => {
    expect(isCohort2027('2027 届')).toBe(true);
    expect(isCohort2027('27届')).toBe(true);
    expect(isCohort2027('26届')).toBe(false);
    expect(isCohort2027(null)).toBe(false);
  });
});

describe('normalizeOfficialStats · 官方统计文件校验', () => {
  it('字段齐全时原样规范化，并补齐四个口径定义', () => {
    const normalized = normalizeOfficialStats(official);
    expect(normalized.companies).toBe(12355);
    expect(normalized.positions).toBe(49286);
    expect(normalized.snapshotRev).toBe(435);
    expect(normalized.definitions).toEqual(CATALOG_DEFINITIONS);
  });

  it('公司/岗位缺失或非整数时返回 null，不把脏值当官方数', () => {
    expect(normalizeOfficialStats({ positions: 1 })).toBeNull();
    expect(normalizeOfficialStats({ companies: 1.5, positions: 1 })).toBeNull();
    expect(normalizeOfficialStats({ companies: -1, positions: 1 })).toBeNull();
    expect(normalizeOfficialStats(null)).toBeNull();
  });
});

describe('loadOfficialStats · 文件读取降级', () => {
  it('读取成功返回 official 且 degraded=false', async () => {
    const outcome = await loadOfficialStats({
      readFileImpl: async () => JSON.stringify(official),
    });
    expect(outcome.degraded).toBe(false);
    expect(outcome.official.companies).toBe(12355);
  });

  it('文件缺失或 JSON 非法时返回 official=null 且 degraded=true，不抛错', async () => {
    const missing = await loadOfficialStats({
      readFileImpl: async () => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    });
    expect(missing).toEqual({ official: null, degraded: true });

    const broken = await loadOfficialStats({ readFileImpl: async () => '{not-json' });
    expect(broken).toEqual({ official: null, degraded: true });
  });
});

describe('buildJobStatsEnvelope · 官方口径与实测口径分列', () => {
  it('官方文件可用时，公司/岗位取官方数，实测数单列，degraded=false', () => {
    const envelope = buildJobStatsEnvelope({
      items,
      snapshotAt: '2026-12-13T16:34:14.131Z',
      sourceLabel: '27届网申汇总表',
      official,
      degraded: false,
    });

    expect(envelope.companies).toBe(12355);
    expect(envelope.positions).toBe(49286);
    expect(envelope.officialSource).toBe(true);
    expect(envelope.degraded).toBe(false);
    expect(envelope.browsableRecords).toBe(4);
    expect(envelope.campus2027).toBe(2);
    expect(envelope.bachelorReachable).toBe(2);
    expect(envelope.definitions).toEqual(CATALOG_DEFINITIONS);
  });

  it('官方文件缺失时公司/岗位降级为快照实测值，并置 degraded=true', () => {
    const envelope = buildJobStatsEnvelope({
      items,
      snapshotAt: '2026-12-13T16:34:14.131Z',
      sourceLabel: '27届网申汇总表',
      official: null,
      degraded: true,
    });

    expect(envelope.companies).toBe(3);
    expect(envelope.positions).toBe(4);
    expect(envelope.officialSource).toBe(false);
    expect(envelope.degraded).toBe(true);
    expect(envelope.browsableRecords).toBe(4);
  });
});
