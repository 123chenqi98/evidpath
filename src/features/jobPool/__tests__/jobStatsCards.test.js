// S56 岗位池统计卡：官方统计口径与当前可浏览记录数分列，缺失时回落「—」不伪造 0。
import { describe, expect, it } from 'vitest';
import { buildJobStatsCards } from '../jobTableModel';

const definitions = {
  companies: '官方：收录公司数',
  positions: '官方：收录岗位数',
  campus2027: '实测：27 届记录数',
  bachelorReachable: '实测：本科起可投记录数',
};

const stats = {
  source: 'catalog_stats',
  companies: 12355,
  positions: 49286,
  campus2027: 10596,
  bachelorReachable: 10982,
  browsableRecords: 12350,
  definitions,
};

describe('buildJobStatsCards 官方口径与可浏览记录分列', () => {
  it('三卡固定顺序：收录公司 / 收录岗位 / 当前可浏览', () => {
    const cards = buildJobStatsCards(stats);
    expect(cards.map((card) => card.key)).toEqual(['companies', 'positions', 'browsable']);
    expect(cards.map((card) => card.label)).toEqual(['收录公司', '收录岗位', '当前可浏览']);
  });

  it('官方公司数不会被标成岗位数：两张卡各取各的字段', () => {
    const [companies, positions] = buildJobStatsCards(stats);
    expect(companies.value).toBe('12,355');
    expect(positions.value).toBe('49,286');
    expect(companies.value).not.toBe(positions.value);
    expect(companies.hint).toBe(definitions.companies);
    expect(positions.hint).toBe(definitions.positions);
  });

  it('第三卡展示当前可浏览记录数，27 届与本科起可投作为实测明细', () => {
    const [, , browsable] = buildJobStatsCards(stats);
    expect(browsable.value).toBe('12,350');
    expect(browsable.hint).toContain('27 届 10,596');
    expect(browsable.hint).toContain('本科起可投 10,982');
  });

  it('统计未取到或字段缺失时回落「—」，绝不显示 0 冒充真实计数', () => {
    const empty = buildJobStatsCards(null).map((card) => card.value);
    expect(empty).toEqual(['—', '—', '—']);

    const partial = buildJobStatsCards({ companies: 1 });
    expect(partial[0].value).toBe('1');
    expect(partial[1].value).toBe('—');
    expect(partial[2].value).toBe('—');
  });

  it('非法数值（负数 / NaN / 非数字）统一回落「—」', () => {
    const cards = buildJobStatsCards({
      companies: -1,
      positions: Number.NaN,
      browsableRecords: 'not-a-number',
    });
    expect(cards.map((card) => card.value)).toEqual(['—', '—', '—']);
  });
});
