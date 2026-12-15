// S58 对比已选集合模型测试：node 环境、无 React 渲染，断言可重放。
// 口径变化：真实岗位与夹具岗位同权，任意 2–5 个岗位都可对比，不再有引擎可选隔离。
import { describe, expect, it } from 'vitest';
import {
  COMPARE_MAX,
  COMPARE_MIN,
  buildCompareHint,
  canCompare,
  dedupeCompareIds,
  removeCompareJob,
  toggleCompareJob,
} from '../compareSelection';

describe('dedupeCompareIds 去重', () => {
  it('保持首次出现顺序，丢弃空串与非字符串', () => {
    expect(dedupeCompareIds(['AJOB-2', '', 'AJOB-1', 'AJOB-2', null, 'AJOB-3'])).toEqual([
      'AJOB-2',
      'AJOB-1',
      'AJOB-3',
    ]);
  });

  it('非数组输入安全返回空数组', () => {
    expect(dedupeCompareIds(null)).toEqual([]);
  });
});

describe('toggleCompareJob 切换选择', () => {
  it('真实岗位可直接加入（不再有远程岗隔离）', () => {
    expect(toggleCompareJob(['JOB-001'], 'AJOB-reczz28kXe6lEQjY', COMPARE_MAX)).toEqual([
      'JOB-001',
      'AJOB-reczz28kXe6lEQjY',
    ]);
  });

  it('已选岗位再次切换则移除，其余顺序不变', () => {
    expect(toggleCompareJob(['A', 'B', 'C'], 'B', COMPARE_MAX)).toEqual(['A', 'C']);
  });

  it('重复 id 输入自动去重，不会重复计数', () => {
    expect(toggleCompareJob(['A', 'A', 'B'], 'C', COMPARE_MAX)).toEqual(['A', 'B', 'C']);
  });

  it('已达 5 个上限后拒绝新增且内容不变', () => {
    const five = ['A', 'B', 'C', 'D', 'E'];
    expect(toggleCompareJob(five, 'F', COMPARE_MAX)).toEqual(five);
  });

  it('达上限后仍可移除已有岗位', () => {
    expect(toggleCompareJob(['A', 'B', 'C', 'D', 'E'], 'C', COMPARE_MAX)).toEqual([
      'A',
      'B',
      'D',
      'E',
    ]);
  });

  it('空 jobId 不写入', () => {
    expect(toggleCompareJob(['A'], '', COMPARE_MAX)).toEqual(['A']);
  });
});

describe('removeCompareJob 单个移除', () => {
  it('只移除目标岗位，其余保持选择顺序', () => {
    expect(removeCompareJob(['A', 'B', 'C'], 'B')).toEqual(['A', 'C']);
  });

  it('目标不存在时原样返回全部岗位', () => {
    expect(removeCompareJob(['A', 'B'], 'Z')).toEqual(['A', 'B']);
  });
});

describe('canCompare 对比门禁', () => {
  it('0/1 个低于下限为 false', () => {
    expect(canCompare([], COMPARE_MIN, COMPARE_MAX)).toBe(false);
    expect(canCompare(['A'], COMPARE_MIN, COMPARE_MAX)).toBe(false);
  });

  it('2–5 个为 true；重复 id 只按去重后计数', () => {
    expect(canCompare(['A', 'B'], COMPARE_MIN, COMPARE_MAX)).toBe(true);
    expect(canCompare(['A', 'B', 'C', 'D', 'E'], COMPARE_MIN, COMPARE_MAX)).toBe(true);
    expect(canCompare(['A', 'A'], COMPARE_MIN, COMPARE_MAX)).toBe(false);
  });

  it('超过上限为 false', () => {
    expect(canCompare(['A', 'B', 'C', 'D', 'E', 'F'], COMPARE_MIN, COMPARE_MAX)).toBe(false);
  });
});

describe('buildCompareHint 四态文案', () => {
  it('0 个：提示先添加至少下限数量', () => {
    expect(buildCompareHint(0, 2, 5)).toBe('请先添加至少 2 个岗位再发起对比');
  });

  it('不足：提示还差几个并回显当前进度', () => {
    expect(buildCompareHint(1, 2, 5)).toBe('再添加 1 个岗位即可生成对比矩阵（当前 1/5）');
  });

  it('超限：提示移除多余选择', () => {
    expect(buildCompareHint(6, 2, 5)).toBe('最多选择 5 个岗位，请移除 1 个（当前 6 个）');
  });

  it('区间内：提示矩阵随选择实时更新', () => {
    expect(buildCompareHint(3, 2, 5)).toBe('已满足对比条件（3/5），矩阵随选择实时更新');
  });
});
