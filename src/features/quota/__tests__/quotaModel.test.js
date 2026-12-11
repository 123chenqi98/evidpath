// S44 免费额度纯函数用例：node 环境，纯内存 Map 注入，不碰真实 localStorage。
// 口径：只有真正拿到模型回答才计次；键固定 evidpath:quota:v1: 前缀；存储异常一律不抛错。
import { describe, expect, it } from 'vitest';
import {
  FREE_QUOTA_TOTAL,
  QUOTA_ENTRY_EXHAUSTED_HINT,
  QUOTA_ENTRY_LABEL,
  QUOTA_EXHAUSTED_NOTICE,
  QUOTA_LOCAL_NOTICE,
  QUOTA_PLAN_NOTICE,
  QUOTA_STORAGE_KEYS,
  QUOTA_STORAGE_PREFIX,
  computeQuotaSnapshot,
  countsAgainstQuota,
  incrementQuotaUsed,
  normalizeUsed,
  parseQuotaUsed,
  readQuotaUsed,
  writeQuotaUsed,
} from '../quotaModel';

function createMemoryStorage(initial) {
  const map = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    read: (key) => (map.has(key) ? map.get(key) : null),
  };
}

describe('配额键与口径常量', () => {
  it('前缀固定为 evidpath:quota:v1:，已用次数的键带在同一前缀下', () => {
    expect(QUOTA_STORAGE_PREFIX).toBe('evidpath:quota:v1:');
    expect(QUOTA_STORAGE_KEYS.used.startsWith(QUOTA_STORAGE_PREFIX)).toBe(true);
    expect(QUOTA_STORAGE_KEYS.used).toBe('evidpath:quota:v1:used');
  });

  it('总次数是正的可展示数值，本地口径文案含「清除浏览器数据会重置」', () => {
    expect(FREE_QUOTA_TOTAL).toBeGreaterThan(0);
    expect(QUOTA_LOCAL_NOTICE).toContain('本地统计');
    expect(QUOTA_LOCAL_NOTICE).toContain('清除浏览器数据会重置');
  });

  it('会员入口只声明「暂未开放」，用尽提示给出不锁功能的真实说明', () => {
    expect(QUOTA_PLAN_NOTICE).toContain('暂未开放');
    expect(QUOTA_EXHAUSTED_NOTICE).toContain('免费额度已用完');
    expect(QUOTA_EXHAUSTED_NOTICE).toContain('不锁任何功能');
    expect(QUOTA_EXHAUSTED_NOTICE).toContain(QUOTA_LOCAL_NOTICE);
  });
});

describe('normalizeUsed / parseQuotaUsed', () => {
  it('只接受有限非负数并向下取整，其余一律按 0', () => {
    expect(normalizeUsed(3)).toBe(3);
    expect(normalizeUsed(2.7)).toBe(2);
    expect(normalizeUsed(-1)).toBe(0);
    expect(normalizeUsed(Number.NaN)).toBe(0);
    expect(normalizeUsed(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('存储原值乱码、空串、null 都安全回落为 0；数字串按十进制解析', () => {
    expect(parseQuotaUsed('4')).toBe(4);
    expect(parseQuotaUsed(' 7 ')).toBe(7);
    expect(parseQuotaUsed('2.9')).toBe(2);
    expect(parseQuotaUsed('-5')).toBe(0);
    expect(parseQuotaUsed('abc')).toBe(0);
    expect(parseQuotaUsed('')).toBe(0);
    expect(parseQuotaUsed(null)).toBe(0);
  });
});

describe('已用次数的读写与累加', () => {
  it('缺失键读作 0，写入后可读回，累加只 +1', () => {
    const storage = createMemoryStorage();

    expect(readQuotaUsed(storage)).toBe(0);
    expect(writeQuotaUsed(storage, 2)).toBe(2);
    expect(storage.read(QUOTA_STORAGE_KEYS.used)).toBe('2');
    expect(incrementQuotaUsed(storage)).toBe(3);
    expect(readQuotaUsed(storage)).toBe(3);
  });

  it('写入负数/小数时按键内口径归一，不留下非法值', () => {
    const storage = createMemoryStorage();

    expect(writeQuotaUsed(storage, -4)).toBe(0);
    expect(storage.read(QUOTA_STORAGE_KEYS.used)).toBe('0');
    expect(writeQuotaUsed(storage, 5.9)).toBe(5);
  });

  it('读取抛错按 0 处理，写入抛错只返回内存值，绝不把异常抛给 UI', () => {
    const throwing = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
      removeItem: () => {},
    };

    expect(() => readQuotaUsed(throwing)).not.toThrow();
    expect(readQuotaUsed(throwing)).toBe(0);
    expect(() => writeQuotaUsed(throwing, 3)).not.toThrow();
    expect(writeQuotaUsed(throwing, 3)).toBe(3);
    expect(incrementQuotaUsed(throwing)).toBe(1);
  });
});

describe('computeQuotaSnapshot', () => {
  it('未用时展示「免费额度：已用 0 / 共 20 次」并给出剩余次数', () => {
    const snapshot = computeQuotaSnapshot(0);

    expect(snapshot).toMatchObject({
      used: 0,
      total: FREE_QUOTA_TOTAL,
      remaining: FREE_QUOTA_TOTAL,
      exhausted: false,
      usedRatio: 0,
      headline: `免费额度：已用 0 / 共 ${FREE_QUOTA_TOTAL} 次`,
      usageText: `已用 0 / 共 ${FREE_QUOTA_TOTAL} 次`,
      remainingText: `剩余 ${FREE_QUOTA_TOTAL} 次`,
    });
  });

  it('用掉部分次数时已用/剩余/进度三者一致', () => {
    const snapshot = computeQuotaSnapshot(3, 20);

    expect(snapshot.headline).toBe('免费额度：已用 3 / 共 20 次');
    expect(snapshot.remaining).toBe(17);
    expect(snapshot.usedRatio).toBeCloseTo(0.15, 5);
    expect(snapshot.exhausted).toBe(false);
    expect(snapshot.remainingText).toBe('剩余 17 次');
  });

  it('正好用尽即 exhausted，剩余 0 且进度条封顶', () => {
    const snapshot = computeQuotaSnapshot(20, 20);

    expect(snapshot.exhausted).toBe(true);
    expect(snapshot.remaining).toBe(0);
    expect(snapshot.usedRatio).toBe(1);
    expect(snapshot.remainingText).toBe('免费额度已用完');
  });

  it('超出上限（历史脏数据）仍按封顶展示，不出现负数剩余', () => {
    const snapshot = computeQuotaSnapshot(28, 20);

    expect(snapshot.used).toBe(28);
    expect(snapshot.remaining).toBe(0);
    expect(snapshot.exhausted).toBe(true);
    expect(snapshot.usedRatio).toBe(1);
  });

  it('总次数非法时兜底为 1，不产生除零或「共 0 次」', () => {
    expect(computeQuotaSnapshot(0, 0).total).toBe(1);
    expect(computeQuotaSnapshot(0, 0).usedRatio).toBe(0);
    expect(computeQuotaSnapshot(1, Number.NaN).exhausted).toBe(true);
  });
});

describe('countsAgainstQuota：计数口径不虚增', () => {
  it('只有真实模型回答计入，规则卡片一律不计', () => {
    expect(countsAgainstQuota('answer')).toBe(true);
    expect(countsAgainstQuota('card')).toBe(false);
  });
});

describe('S46 额度入口降权文案', () => {
  it('页眉入口与用尽提示都不含次数数字，额度数字只点击后才可见', () => {
    expect(QUOTA_ENTRY_LABEL.length).toBeGreaterThan(0);
    expect(QUOTA_ENTRY_LABEL).not.toMatch(/\d/);
    expect(QUOTA_ENTRY_EXHAUSTED_HINT).not.toMatch(/\d/);
  });

  it('用尽提示仍可被发现且不锁功能，口径与 S44 一致', () => {
    expect(QUOTA_ENTRY_EXHAUSTED_HINT).toContain('免费额度已用完');
    expect(QUOTA_ENTRY_EXHAUSTED_HINT).toContain('点击查看');
    expect(QUOTA_EXHAUSTED_NOTICE).toContain('不锁任何功能');
  });

  it('面板内仍展示完整额度口径（功能未删除）', () => {
    const snapshot = computeQuotaSnapshot(0);

    expect(snapshot.headline).toContain('免费额度');
    expect(snapshot.headline).toContain(String(FREE_QUOTA_TOTAL));
    expect(snapshot.remainingText).toBe(`剩余 ${FREE_QUOTA_TOTAL} 次`);
  });
});
