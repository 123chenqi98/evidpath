// S44 配额计数器用例：注入纯内存存储，node 环境不触发真实 localStorage。
// 口径：计次先落盘再通知订阅者；同一份存储重建计数器能读回已用次数（等价刷新后保留）。
import { describe, expect, it, vi } from 'vitest';
import { QUOTA_STORAGE_KEYS } from '../quotaModel';
import { createQuotaCounter } from '../quotaStore';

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

describe('createQuotaCounter', () => {
  it('初始按存储里的已用次数还原，缺失键为 0', () => {
    expect(createQuotaCounter(createMemoryStorage()).getSnapshot().used).toBe(0);

    const restored = createQuotaCounter(
      createMemoryStorage({ [QUOTA_STORAGE_KEYS.used]: '6' }),
      20,
    );
    expect(restored.getSnapshot().used).toBe(6);
    expect(restored.getSnapshot().remaining).toBe(14);
  });

  it('recordUse 每次 +1 并落盘，重建计数器（模拟刷新）后次数保留', () => {
    const storage = createMemoryStorage();
    const counter = createQuotaCounter(storage, 20);

    expect(counter.recordUse().used).toBe(1);
    expect(counter.recordUse().used).toBe(2);
    expect(storage.read(QUOTA_STORAGE_KEYS.used)).toBe('2');

    const afterReload = createQuotaCounter(storage, 20);
    expect(afterReload.getSnapshot().used).toBe(2);
    expect(afterReload.getSnapshot().remaining).toBe(18);
  });

  it('getSnapshot 返回稳定引用：未计次时连续读取同一对象', () => {
    const counter = createQuotaCounter(createMemoryStorage(), 20);
    const first = counter.getSnapshot();

    expect(counter.getSnapshot()).toBe(first);
    expect(counter.recordUse()).not.toBe(first);
  });

  it('recordUse 通知订阅者，退订后不再收到通知', () => {
    const counter = createQuotaCounter(createMemoryStorage(), 20);
    const onFirst = vi.fn();
    const onSecond = vi.fn();

    const unsubscribeFirst = counter.subscribe(onFirst);
    counter.subscribe(onSecond);

    counter.recordUse();
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(onSecond).toHaveBeenCalledTimes(1);

    unsubscribeFirst();
    counter.recordUse();
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(onSecond).toHaveBeenCalledTimes(2);
  });

  it('单个订阅者抛错不影响其它订阅者，也不打断计次', () => {
    const storage = createMemoryStorage();
    const counter = createQuotaCounter(storage, 20);
    const healthy = vi.fn();

    counter.subscribe(() => {
      throw new Error('listener boom');
    });
    counter.subscribe(healthy);

    expect(() => counter.recordUse()).not.toThrow();
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(counter.getSnapshot().used).toBe(1);
  });

  it('用满自定义上限即 exhausted，用尽后仍可继续计次（不锁功能）', () => {
    const counter = createQuotaCounter(createMemoryStorage(), 2);

    expect(counter.recordUse().exhausted).toBe(false);
    expect(counter.recordUse().exhausted).toBe(true);
    expect(counter.getSnapshot().remainingText).toBe('免费额度已用完');

    const beyond = counter.recordUse();
    expect(beyond.used).toBe(3);
    expect(beyond.remaining).toBe(0);
    expect(beyond.exhausted).toBe(true);
  });

  it('存储不可写时不抛错，本次会话按内存值展示', () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('storage blocked');
      },
      removeItem: () => {},
    };
    const counter = createQuotaCounter(blocked, 20);

    expect(() => counter.recordUse()).not.toThrow();
    expect(counter.getSnapshot().used).toBe(1);
  });
});
