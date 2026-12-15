// S57 分页跳转输入解析测试。
import { describe, expect, it } from 'vitest';
import { parsePageJump } from '../jobTableModel';

describe('parsePageJump', () => {
  it('合法字符串/数字页码返回数字', () => {
    expect(parsePageJump('3', 10)).toBe(3);
    expect(parsePageJump(3, 10)).toBe(3);
    expect(parsePageJump(' 12 ', 20)).toBe(12);
  });

  it('边界 1 与总页数合法', () => {
    expect(parsePageJump('1', 1)).toBe(1);
    expect(parsePageJump('20', 20)).toBe(20);
  });

  it('超出总页数返回 null', () => {
    expect(parsePageJump('21', 20)).toBeNull();
    expect(parsePageJump('999', 3)).toBeNull();
  });

  it('非法输入返回 null', () => {
    expect(parsePageJump('', 10)).toBeNull();
    expect(parsePageJump('abc', 10)).toBeNull();
    expect(parsePageJump('1.5', 10)).toBeNull();
    expect(parsePageJump('-2', 10)).toBeNull();
    expect(parsePageJump('0', 10)).toBeNull();
    expect(parsePageJump(null, 10)).toBeNull();
    expect(parsePageJump(undefined, 10)).toBeNull();
  });

  it('总页数非法时按 1 处理', () => {
    expect(parsePageJump('1', 0)).toBe(1);
    expect(parsePageJump('1', null)).toBe(1);
    expect(parsePageJump('2', 1)).toBeNull();
  });
});
