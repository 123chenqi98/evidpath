// S58 档案就绪判定纯函数测试：不触网、不读写 storage。
import { describe, expect, it } from 'vitest';
import { isDecisionProfileReady } from '../decisionContext';

describe('isDecisionProfileReady 档案就绪判定', () => {
  it('null / undefined / 非对象一律未就绪', () => {
    expect(isDecisionProfileReady(null)).toBe(false);
    expect(isDecisionProfileReady(undefined)).toBe(false);
    expect(isDecisionProfileReady('张三')).toBe(false);
  });

  it('姓名为空或纯空格视为未就绪（与 api.ts 请求档案口径一致）', () => {
    expect(isDecisionProfileReady({})).toBe(false);
    expect(isDecisionProfileReady({ name: '' })).toBe(false);
    expect(isDecisionProfileReady({ name: '   ' })).toBe(false);
    expect(isDecisionProfileReady({ name: 123 })).toBe(false);
  });

  it('姓名非空即视为已保存可评分档案', () => {
    expect(isDecisionProfileReady({ name: '李明' })).toBe(true);
    expect(isDecisionProfileReady({ name: '  李明  ' })).toBe(true);
  });
});
