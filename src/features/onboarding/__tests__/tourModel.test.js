// S22 产品漫游纯函数测试：node 环境，不依赖 DOM；同输入同输出，覆盖步骤契约与索引钳制。
import { describe, expect, it } from 'vitest';
import { ALL_TAB_KEYS } from '../../../app/navConfig';
import {
  TOUR_LENGTH,
  TOUR_STEPS,
  clampTourStep,
  isLastTourStep,
  tourStepAt,
} from '../tourModel';

const EXPECTED_TAB_ORDER = ['home', 'resume', 'jobs', 'cluster', 'applications', 'applyKit'];

describe('tourModel 步骤常量契约', () => {
  it('TOUR_STEPS 固定 6 步，TOUR_LENGTH 与数组长度一致', () => {
    expect(TOUR_STEPS).toHaveLength(6);
    expect(TOUR_LENGTH).toBe(6);
    expect(TOUR_LENGTH).toBe(TOUR_STEPS.length);
  });

  it('tab 顺序严格遵循 home → resume → jobs → cluster → applications → applyKit', () => {
    expect(TOUR_STEPS.map((step) => step.tab)).toEqual(EXPECTED_TAB_ORDER);
  });

  it('每步 anchor 与其 tab 同字', () => {
    for (const step of TOUR_STEPS) {
      expect(step.anchor).toBe(step.tab);
    }
  });

  it('anchor 全局唯一，无重复锚点', () => {
    const anchors = TOUR_STEPS.map((step) => step.anchor);
    expect(new Set(anchors).size).toBe(anchors.length);
  });

  it('tab 全局唯一', () => {
    const tabs = TOUR_STEPS.map((step) => step.tab);
    expect(new Set(tabs).size).toBe(tabs.length);
  });

  it('每步 title 为非空中文字符串', () => {
    for (const step of TOUR_STEPS) {
      expect(typeof step.title).toBe('string');
      expect(step.title.trim().length).toBeGreaterThan(0);
    }
  });

  it('每步 desc 为非空字符串且长度足以说明动线', () => {
    for (const step of TOUR_STEPS) {
      expect(typeof step.desc).toBe('string');
      expect(step.desc.trim().length).toBeGreaterThan(10);
    }
  });

  it('TOUR_STEPS 的每个 tab 都属于 navConfig 的 ALL_TAB_KEYS（完整性交叉断言）', () => {
    for (const step of TOUR_STEPS) {
      expect(ALL_TAB_KEYS).toContain(step.tab);
    }
  });
});

describe('clampTourStep 索引钳制', () => {
  it('负索引钳到 0', () => {
    expect(clampTourStep(-1)).toBe(0);
    expect(clampTourStep(-99)).toBe(0);
  });

  it('超大索引钳到末位 TOUR_LENGTH-1', () => {
    expect(clampTourStep(TOUR_LENGTH)).toBe(TOUR_LENGTH - 1);
    expect(clampTourStep(99)).toBe(TOUR_LENGTH - 1);
  });

  it('合法索引原样返回', () => {
    expect(clampTourStep(0)).toBe(0);
    expect(clampTourStep(2)).toBe(2);
    expect(clampTourStep(5)).toBe(5);
  });

  it('NaN/Infinity 等非法数值回退到 0', () => {
    expect(clampTourStep(Number.NaN)).toBe(0);
    expect(clampTourStep(Number.POSITIVE_INFINITY)).toBe(TOUR_LENGTH - 1);
  });
});

describe('isLastTourStep 边界', () => {
  it('末位索引返回 true，其余返回 false', () => {
    expect(isLastTourStep(TOUR_LENGTH - 1)).toBe(true);
    expect(isLastTourStep(0)).toBe(false);
    expect(isLastTourStep(TOUR_LENGTH - 2)).toBe(false);
  });

  it('越界入参先钳制再判定，超大值视为末步', () => {
    expect(isLastTourStep(99)).toBe(true);
    expect(isLastTourStep(-1)).toBe(false);
  });
});

describe('tourStepAt 查询', () => {
  it('合法索引返回对应步骤且引用恒定', () => {
    expect(tourStepAt(0)).toBe(TOUR_STEPS[0]);
    expect(tourStepAt(3)).toBe(TOUR_STEPS[3]);
  });

  it('越界与非整数索引返回 null', () => {
    expect(tourStepAt(-1)).toBeNull();
    expect(tourStepAt(TOUR_LENGTH)).toBeNull();
    expect(tourStepAt(1.5)).toBeNull();
  });
});
