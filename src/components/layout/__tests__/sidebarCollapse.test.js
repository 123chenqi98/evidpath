// S12 侧栏分组折叠纯逻辑测试：node 环境，不依赖 DOM；锁定分组（含当前 coachmark 步骤）强制展开。
import { describe, expect, it } from 'vitest';
import {
  createInitialCollapse,
  findLockedGroupKey,
  isGroupCollapsed,
  toggleGroupCollapse,
} from '../sidebarCollapse';

describe('createInitialCollapse', () => {
  it('默认空状态：所有分组展开，刷新即回到默认（无持久化）', () => {
    expect(createInitialCollapse()).toEqual({});
  });
});

describe('findLockedGroupKey', () => {
  it('无进行中引导步骤时不锁定任何分组', () => {
    expect(findLockedGroupKey(null)).toBeNull();
  });

  it('按 coachmark 步骤定位所属漏斗分组', () => {
    expect(findLockedGroupKey('s1_resume')).toBe('prep');
    expect(findLockedGroupKey('s2_evidence')).toBe('discover');
    expect(findLockedGroupKey('s3_cluster')).toBe('decide');
    expect(findLockedGroupKey('s4_track')).toBe('track');
  });
});

describe('isGroupCollapsed', () => {
  it('未记录的分组默认展开', () => {
    expect(isGroupCollapsed({}, 'prep', null)).toBe(false);
  });

  it('按内存折叠态判断收起', () => {
    expect(isGroupCollapsed({ discover: true }, 'discover', null)).toBe(true);
  });

  it('锁定分组即使被标记折叠也强制视为展开', () => {
    expect(isGroupCollapsed({ decide: true }, 'decide', 'decide')).toBe(false);
  });
});

describe('toggleGroupCollapse', () => {
  it('在展开/收起之间切换且不改动其他分组', () => {
    const first = toggleGroupCollapse({ discover: true }, 'prep', null);
    expect(first).toEqual({ discover: true, prep: true });

    const second = toggleGroupCollapse(first, 'discover', null);
    expect(second).toEqual({ discover: false, prep: true });
  });

  it('对锁定分组的折叠请求返回原状态引用，coachmark 锚点永不隐藏', () => {
    const state = { decide: false };
    const next = toggleGroupCollapse(state, 'decide', 'decide');
    expect(next).toBe(state);
    expect(next).toEqual({ decide: false });
  });

  it('锁定其他分组时，非锁定分组仍可正常折叠', () => {
    const next = toggleGroupCollapse({}, 'prep', 'decide');
    expect(next).toEqual({ prep: true });
    expect(isGroupCollapsed(next, 'decide', 'decide')).toBe(false);
  });
});
