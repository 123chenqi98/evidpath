// S57 统计四卡模型测试：取值、口径文案、失败显 —、北京时间格式化。
import { describe, expect, it } from 'vitest';
import {
  buildPoolStatCards,
  buildStatsSourceMeta,
  formatBeijingDateTime,
  formatStatCount,
} from '../jobPoolStatsModel';

const stats = {
  companies: 12355,
  positions: 49286,
  campus2027: 10596,
  bachelorReachable: 10982,
  browsableRecords: 12350,
  sourceLabel: '27届网申汇总表',
  snapshotAt: '2026-12-13T16:34:14.131Z',
  snapshotRev: 435,
  officialSource: true,
  definitions: {
    companies: '自定义公司口径',
  },
};

describe('formatStatCount', () => {
  it('千分位格式化', () => {
    expect(formatStatCount(12355)).toBe('12,355');
    expect(formatStatCount('49286')).toBe('49,286');
  });

  it('非法值显 — 而不是 0', () => {
    expect(formatStatCount(null)).toBe('—');
    expect(formatStatCount(undefined)).toBe('—');
    expect(formatStatCount('abc')).toBe('—');
    expect(formatStatCount(-3)).toBe('—');
  });
});

describe('buildPoolStatCards', () => {
  it('返回四张卡且取值/标签正确', () => {
    const cards = buildPoolStatCards(stats);
    expect(cards.map((c) => c.key)).toEqual(['companies', 'positions', 'campus2027', 'bachelorReachable']);
    expect(cards.map((c) => c.value)).toEqual(['12,355', '49,286', '10,596', '10,982']);
    expect(cards.every((c) => c.available)).toBe(true);
  });

  it('优先使用接口 definitions，缺字段回落内置同文口径', () => {
    const cards = buildPoolStatCards(stats);
    expect(cards[0].definition).toBe('自定义公司口径');
    expect(cards[1].definition).toContain('招聘职位');
  });

  it('接口失败（null）时四卡全部不可用并显 —', () => {
    const cards = buildPoolStatCards(null);
    expect(cards).toHaveLength(4);
    expect(cards.every((c) => c.value === '—' && c.available === false)).toBe(true);
    expect(cards[0].definition).toContain('企业');
  });

  it('字段缺失但对象存在时该卡显 —', () => {
    const cards = buildPoolStatCards({ companies: 10, positions: null });
    expect(cards[0].value).toBe('10');
    expect(cards[1].value).toBe('—');
    expect(cards[1].available).toBe(false);
  });
});

describe('formatBeijingDateTime', () => {
  it('UTC 时间按北京时间格式化', () => {
    // 2026-12-13T16:34:14Z = 2026-12-14 00:34:14 北京时间
    expect(formatBeijingDateTime('2026-12-13T16:34:14.131Z')).toBe('2026-12-14 00:34:14');
  });

  it('非法输入返回空串', () => {
    expect(formatBeijingDateTime('')).toBe('');
    expect(formatBeijingDateTime('not-a-date')).toBe('');
    expect(formatBeijingDateTime(null)).toBe('');
  });
});

describe('buildStatsSourceMeta', () => {
  it('抽取来源、北京时间快照与可浏览记录', () => {
    const meta = buildStatsSourceMeta(stats);
    expect(meta.sourceLabel).toBe('27届网申汇总表');
    expect(meta.snapshotBeijing).toBe('2026-12-14 00:34:14');
    expect(meta.browsableRecords).toBe('12,350');
    expect(meta.officialSource).toBe(true);
  });

  it('null 安全返回 null；缺来源标签回落默认', () => {
    expect(buildStatsSourceMeta(null)).toBeNull();
    const meta = buildStatsSourceMeta({});
    expect(meta.sourceLabel).toBe('27届网申汇总表');
    expect(meta.browsableRecords).toBe('—');
  });
});
