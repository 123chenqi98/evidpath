// S36 tabLocation 纯函数测试：node 环境，不触碰 window/location；
// tab 清单复用 navConfig 的 ALL_TAB_KEYS，不硬编码第二份字面量列表。
import { describe, expect, it } from 'vitest';
import { ALL_TAB_KEYS, HOME_TAB_KEY } from '../navConfig';
import { parseTabFromHash, tabToHash } from '../tabLocation';

describe('tabToHash 地址映射', () => {
  it('ALL_TAB_KEYS 固定七个 TabKey，映射测试全部基于该清单', () => {
    expect(ALL_TAB_KEYS).toHaveLength(7);
    expect(new Set(ALL_TAB_KEYS).size).toBe(7);
  });

  it('首页映射根地址 #/，其余模块映射 #/<tab>', () => {
    expect(tabToHash(HOME_TAB_KEY)).toBe('#/');
    for (const tab of ALL_TAB_KEYS) {
      const expected = tab === HOME_TAB_KEY ? '#/' : `#/${tab}`;
      expect(tabToHash(tab)).toBe(expected);
    }
  });

  it('七个 TabKey 与 hash 双向往返一致', () => {
    for (const tab of ALL_TAB_KEYS) {
      expect(parseTabFromHash(tabToHash(tab))).toBe(tab);
    }
  });
});

describe('parseTabFromHash 根地址与空值', () => {
  it('空串、#、#/ 一律落首页', () => {
    for (const hash of ['', '#', '#/']) {
      expect(parseTabFromHash(hash)).toBe(HOME_TAB_KEY);
    }
  });

  it('纯空白或根地址夹带首尾空白仍落首页', () => {
    for (const hash of ['   ', ' # ', ' #/ ', '  ']) {
      expect(parseTabFromHash(hash)).toBe(HOME_TAB_KEY);
    }
  });

  it('#/home 是合法 TabKey，同样解析为首页', () => {
    expect(parseTabFromHash('#/home')).toBe(HOME_TAB_KEY);
  });
});

describe('parseTabFromHash 容错解析', () => {
  it('精确匹配七个合法 #/<tab> 地址', () => {
    for (const tab of ALL_TAB_KEYS) {
      expect(parseTabFromHash(`#/${tab}`)).toBe(tab);
    }
  });

  it('尾随斜杠容错：#/jobs/ 与 #/jobs// 均解析为 jobs', () => {
    expect(parseTabFromHash('#/jobs/')).toBe('jobs');
    expect(parseTabFromHash('#/jobs//')).toBe('jobs');
  });

  it('大小写容错：按小写收敛后匹配', () => {
    expect(parseTabFromHash('#/JOBS')).toBe('jobs');
    expect(parseTabFromHash('#/Applications')).toBe('applications');
    expect(parseTabFromHash('#/APPLYKIT')).toBe('applyKit');
  });

  it('首尾空白容错', () => {
    expect(parseTabFromHash('  #/jobs  ')).toBe('jobs');
    expect(parseTabFromHash('\t#/cluster\t')).toBe('cluster');
  });

  it('夹带 query 时只取路径段：#/jobs?x=1 解析为 jobs，#/?x=1 落首页', () => {
    expect(parseTabFromHash('#/jobs?x=1')).toBe('jobs');
    expect(parseTabFromHash('#/jobs?tab=all&page=2')).toBe('jobs');
    expect(parseTabFromHash('#/?x=1')).toBe(HOME_TAB_KEY);
  });

  it('夹带异常片段（内嵌 #）时只取首个路径段', () => {
    expect(parseTabFromHash('#/jobs#section')).toBe('jobs');
  });
});

describe('parseTabFromHash 非法值兜底', () => {
  it('未知模块、无 # 前缀、多级路径一律落首页且不抛异常', () => {
    for (const hash of ['#/foobar', 'garbage', '#/jobs/extra', '#/jo bs']) {
      expect(parseTabFromHash(hash)).toBe(HOME_TAB_KEY);
    }
  });

  it('非字符串输入兜底落首页而不是抛异常', () => {
    expect(parseTabFromHash(undefined)).toBe(HOME_TAB_KEY);
    expect(parseTabFromHash(null)).toBe(HOME_TAB_KEY);
  });

  it('重复解析幂等：再次转换解析结果保持不变', () => {
    const samples = [
      '',
      '#',
      '#/',
      '#/jobs',
      '#/jobs/',
      '#/JOBS',
      '  #/applications  ',
      '#/jobs?x=1',
      '#/foobar',
      'garbage',
    ];
    for (const hash of samples) {
      const first = parseTabFromHash(hash);
      const second = parseTabFromHash(tabToHash(first));
      expect(second).toBe(first);
      expect(parseTabFromHash(tabToHash(second))).toBe(first);
    }
  });
});
