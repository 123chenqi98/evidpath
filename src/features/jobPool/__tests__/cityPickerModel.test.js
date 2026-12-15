// S57 城市多选选择器纯函数测试：node 环境，不触网、不碰 DOM/存储。
import { describe, expect, it } from 'vitest';
import {
  CITY_SELECT_MAX,
  HOT_CITY_OPTIONS,
  buildHotCityChips,
  filterPickerOptions,
  moveHighlightIndex,
  normalizeSelectedCities,
  toggleCitySelection,
} from '../cityPickerModel';

describe('filterPickerOptions 搜索过滤', () => {
  const options = ['北京', '上海', '深圳', '杭州', '成都', '全国多地'];

  it('空查询返回全量副本且不修改原数组', () => {
    const result = filterPickerOptions(options, '');
    expect(result).toEqual(options);
    expect(result).not.toBe(options);
  });

  it('按子串大小写不敏感匹配（中文直接包含）', () => {
    expect(filterPickerOptions(options, '州')).toEqual(['杭州']);
    expect(filterPickerOptions(['Beijing', 'beijing'], 'BEIJING')).toEqual(['Beijing', 'beijing']);
  });

  it('纯空白查询等同空查询', () => {
    expect(filterPickerOptions(options, '   ')).toHaveLength(options.length);
  });

  it('无命中返回空数组', () => {
    expect(filterPickerOptions(options, '不存在城市')).toEqual([]);
  });

  it('非法入参安全回落空数组', () => {
    expect(filterPickerOptions(null, '北京')).toEqual([]);
    expect(filterPickerOptions(undefined, null)).toEqual([]);
  });
});

describe('buildHotCityChips 热门城市', () => {
  it('只返回真实选项中存在的热门城市并保持固定顺序', () => {
    expect(buildHotCityChips(['武汉', '北京', '杭州'])).toEqual(['北京', '杭州', '武汉']);
  });

  it('数据中没有热门城市时返回空数组', () => {
    expect(buildHotCityChips(['嘉兴', '苏州'])).toEqual([]);
  });

  it('热门常量包含八个约定城市', () => {
    expect(HOT_CITY_OPTIONS).toEqual(['北京', '上海', '深圳', '杭州', '广州', '成都', '南京', '武汉']);
  });
});

describe('toggleCitySelection 多选与上限', () => {
  it('选中新城市追加到末尾', () => {
    expect(toggleCitySelection(['北京'], '上海')).toEqual({
      next: ['北京', '上海'],
      added: true,
      limitReached: false,
    });
  });

  it('再次点击已选城市则取消', () => {
    expect(toggleCitySelection(['北京', '上海'], '北京')).toEqual({
      next: ['上海'],
      added: false,
      limitReached: false,
    });
  });

  it('达到上限后拒绝新增且不改变原数组', () => {
    const selected = ['北京', '上海', '深圳', '杭州', '广州'];
    expect(selected).toHaveLength(CITY_SELECT_MAX);
    const snapshot = [...selected];
    const result = toggleCitySelection(selected, '成都');
    expect(result).toEqual({ next: selected, added: false, limitReached: true });
    expect(selected).toEqual(snapshot);
  });

  it('自定义上限生效', () => {
    const result = toggleCitySelection(['北京'], '上海', 1);
    expect(result.limitReached).toBe(true);
    expect(result.next).toEqual(['北京']);
  });

  it('空城市名安全拒绝', () => {
    expect(toggleCitySelection(['北京'], '  ').next).toEqual(['北京']);
  });
});

describe('normalizeSelectedCities 脏值规范化', () => {
  it('去空白、去重并截断到上限', () => {
    expect(normalizeSelectedCities(['北京', ' 上海 ', '北京', '', '杭州', '深圳', '广州', '成都', '南京', '武汉'])).toEqual([
      '北京',
      '上海',
      '杭州',
      '深圳',
      '广州',
    ]);
  });

  it('非数组与非字符串元素回落', () => {
    expect(normalizeSelectedCities(null)).toEqual([]);
    expect(normalizeSelectedCities({ 0: '北京' })).toEqual([]);
    expect(normalizeSelectedCities(['北京', 1, null, undefined, '上海'])).toEqual(['北京', '上海']);
  });
});

describe('moveHighlightIndex 键盘循环', () => {
  it('向下移动并在末尾循环到 0', () => {
    expect(moveHighlightIndex(0, 1, 3)).toBe(1);
    expect(moveHighlightIndex(2, 1, 3)).toBe(0);
  });

  it('向上移动在首部循环到末尾', () => {
    expect(moveHighlightIndex(0, -1, 3)).toBe(2);
  });

  it('无高亮索引 -1 时按方向落到首/末项', () => {
    expect(moveHighlightIndex(-1, 1, 4)).toBe(0);
    expect(moveHighlightIndex(-1, -1, 4)).toBe(3);
  });

  it('空列表返回 -1', () => {
    expect(moveHighlightIndex(0, 1, 0)).toBe(-1);
  });
});
