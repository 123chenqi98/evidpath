// S18 对比选择模型纯逻辑测试：node 环境、无 React 渲染；范式参照 clusterReducer.test.js。
// 纯函数入参全部显式注入，断言可重放；不触碰 DOM/fetch/localStorage。
import { describe, expect, it } from 'vitest';
import {
  buildCompareHint,
  canSubmit,
  isEngineEligible,
  partitionJobs,
  toggleSelection,
} from '../compareSelection';

describe('isEngineEligible 引擎可选判定', () => {
  it('origin 缺失 / kind 非 remote / kind=remote 三种输入口径正确', () => {
    expect(isEngineEligible({})).toBe(true);
    expect(isEngineEligible({ origin: { kind: 'seed' } })).toBe(true);
    expect(isEngineEligible({ origin: { kind: 'remote' } })).toBe(false);
  });
});

describe('toggleSelection 切换选择', () => {
  it('未选岗位加入集合', () => {
    const next = toggleSelection(new Set(['JOB-001']), 'JOB-002', true, 5);
    expect([...next]).toEqual(['JOB-001', 'JOB-002']);
  });

  it('已选岗位再次切换则移除', () => {
    const next = toggleSelection(new Set(['JOB-001', 'JOB-002']), 'JOB-001', true, 5);
    expect([...next]).toEqual(['JOB-002']);
  });

  it('不可选岗位返回同一 Set 引用且集合内容不变', () => {
    const selected = new Set(['JOB-001']);
    const next = toggleSelection(selected, 'AJOB-001', false, 5);
    expect(Object.is(next, selected)).toBe(true);
    expect([...next]).toEqual(['JOB-001']);
  });

  it('已达上限后加入新岗位返回同一引用且不扩集', () => {
    const selected = new Set(['JOB-001', 'JOB-002', 'JOB-003', 'JOB-004', 'JOB-005']);
    const next = toggleSelection(selected, 'JOB-006', true, 5);
    expect(Object.is(next, selected)).toBe(true);
    expect(next.size).toBe(5);
  });
});

describe('canSubmit 提交门禁', () => {
  const eligibleIds = new Set(['JOB-001', 'JOB-002', 'JOB-003', 'JOB-004', 'JOB-005']);

  it('仅 1 个岗位（低于下限）为 false', () => {
    expect(canSubmit(new Set(['JOB-001']), eligibleIds, 2, 5)).toBe(false);
  });

  it('2–5 个且全部 eligible 为 true', () => {
    expect(canSubmit(new Set(['JOB-001', 'JOB-002']), eligibleIds, 2, 5)).toBe(true);
    expect(
      canSubmit(new Set(['JOB-001', 'JOB-002', 'JOB-003', 'JOB-004', 'JOB-005']), eligibleIds, 2, 5),
    ).toBe(true);
  });

  it('6 个岗位（超过上限）为 false', () => {
    const wideIds = new Set([...eligibleIds, 'JOB-006']);
    const six = new Set(['JOB-001', 'JOB-002', 'JOB-003', 'JOB-004', 'JOB-005', 'JOB-006']);
    expect(canSubmit(six, wideIds, 2, 5)).toBe(false);
  });

  it('混入不可选 id 时为 false', () => {
    expect(canSubmit(new Set(['JOB-001', 'AJOB-009']), eligibleIds, 2, 5)).toBe(false);
  });
});

describe('buildCompareHint 四态文案', () => {
  it('0 个：提示先勾选至少下限数量', () => {
    expect(buildCompareHint(0, 2, 5)).toBe('请勾选至少 2 个岗位再发起对比');
  });

  it('不足：提示还差几个并回显当前进度', () => {
    expect(buildCompareHint(1, 2, 5)).toBe('再选至少 1 个岗位（当前 1/5）');
  });

  it('超限：提示取消多余选择', () => {
    expect(buildCompareHint(6, 2, 5)).toBe('最多选择 5 个岗位，请取消 1 个（当前 6 个）');
  });

  it('区间内：提示可生成对比', () => {
    expect(buildCompareHint(3, 2, 5)).toBe('已满足发起条件（3/5），可生成对比');
  });
});

describe('partitionJobs 目录分组', () => {
  it('按 eligibleIds 拆分两组且严格保持目录原顺序', () => {
    const jobs = [
      { id: 'AJOB-001', title: '远程一' },
      { id: 'JOB-001', title: '种子一' },
      { id: 'AJOB-002', title: '远程二' },
      { id: 'JOB-002', title: '种子二' },
    ];
    const eligibleIds = new Set(['JOB-001', 'JOB-002']);
    const result = partitionJobs(jobs, eligibleIds);
    expect(result.eligible.map((job) => job.id)).toEqual(['JOB-001', 'JOB-002']);
    expect(result.remote.map((job) => job.id)).toEqual(['AJOB-001', 'AJOB-002']);
  });

  it('空目录返回双空数组', () => {
    const result = partitionJobs([], new Set());
    expect(result.eligible).toEqual([]);
    expect(result.remote).toEqual([]);
  });
});
