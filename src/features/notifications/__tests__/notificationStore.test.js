// S41 站内消息存储测试：注入内存存储，node 环境直接单测，不碰真实 localStorage。
// 口径：key 前缀固定 evidpath:notifications:v1:，坏 JSON 与存储异常一律安全降级。
import { describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_STORAGE_KEYS,
  READ_IDS_LIMIT,
  createNotificationStore,
  parseReadIds,
  parseStatuses,
  parseSubscriptions,
} from '../notificationStore';
import { createMemoryStorage } from '../../onboarding/onboardingStore';

describe('S41 存储 key 前缀', () => {
  it('三个 key 全部使用 evidpath:notifications:v1: 前缀且互不重复', () => {
    const keys = Object.values(NOTIFICATION_STORAGE_KEYS);
    expect(keys).toHaveLength(3);
    for (const key of keys) {
      expect(key.startsWith('evidpath:notifications:v1:')).toBe(true);
    }
    expect(new Set(keys).size).toBe(3);
  });
});

describe('S41 纯解析函数容错', () => {
  it('坏 JSON / 非数组 / 非字符串项：逐项丢弃不抛错', () => {
    expect(parseReadIds(null)).toEqual([]);
    expect(parseReadIds('not json')).toEqual([]);
    expect(parseReadIds('{}')).toEqual([]);
    expect(parseReadIds('["a",1,null,"a","b"]')).toEqual(['a', 'b']);
  });

  it('订阅解析丢弃字段缺失的脏条目', () => {
    expect(parseSubscriptions('not json')).toEqual([]);
    expect(
      parseSubscriptions(
        JSON.stringify([
          { id: 'sub-1', city: '杭州', direction: '数据分析', createdAt: '2026-12-10T02:00:00.000Z' },
          { id: '', city: '杭州', direction: '', createdAt: '' },
          { id: 'sub-2', city: '', direction: '' },
          { id: 'sub-3', city: '', direction: '', createdAt: '' },
          'oops',
        ]),
      ),
    ).toEqual([
      { id: 'sub-1', city: '杭州', direction: '数据分析', createdAt: '2026-12-10T02:00:00.000Z' },
    ]);
  });

  it('状态基线只保留字符串键值对', () => {
    expect(parseStatuses(null)).toEqual({});
    expect(parseStatuses('[]')).toEqual({});
    expect(parseStatuses(JSON.stringify({ 'APP-1': '笔试', 'APP-2': 1 }))).toEqual({
      'APP-1': '笔试',
    });
  });
});

describe('S41 已读状态：标记 / 持久化 / 上限', () => {
  it('标记已读写入存储，重建 store 后已读状态保留', () => {
    const storage = createMemoryStorage();
    const first = createNotificationStore(storage);
    first.markRead('deadline:JOB-1:2026-12-15');
    expect(first.getSnapshot().readIds).toEqual(['deadline:JOB-1:2026-12-15']);

    const second = createNotificationStore(storage);
    expect(second.getSnapshot().readIds).toEqual(['deadline:JOB-1:2026-12-15']);
  });

  it('重复标记同一 id 幂等，快照引用不变、不额外通知订阅者', () => {
    const store = createNotificationStore(createMemoryStorage());
    const listener = vi.fn();
    store.subscribe(listener);
    store.markRead('status:APP-1:笔试:2026');
    const snapshot = store.getSnapshot();
    store.markRead('status:APP-1:笔试:2026');
    expect(store.getSnapshot()).toBe(snapshot);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('空 id / 纯空格不写入', () => {
    const store = createNotificationStore(createMemoryStorage());
    store.markRead('');
    store.markRead('   ');
    expect(store.getSnapshot().readIds).toEqual([]);
  });

  it('批量标记去重合并；无新增时不触发通知', () => {
    const store = createNotificationStore(createMemoryStorage());
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    store.markManyRead(['a', 'b', 'a']);
    expect(store.getSnapshot().readIds).toEqual(['a', 'b']);
    expect(calls).toBe(1);

    store.markManyRead(['a']);
    expect(calls).toBe(1);
  });

  it(`已读 id 超过 ${READ_IDS_LIMIT} 条时只保留最近写入，存储不无界增长`, () => {
    const store = createNotificationStore(createMemoryStorage());
    const ids = Array.from({ length: READ_IDS_LIMIT + 5 }, (_, index) => `id-${index}`);
    store.markManyRead(ids);
    const readIds = store.getSnapshot().readIds;
    expect(readIds).toHaveLength(READ_IDS_LIMIT);
    expect(readIds[readIds.length - 1]).toBe(`id-${READ_IDS_LIMIT + 4}`);
    expect(readIds).not.toContain('id-0');
  });
});

describe('S41 订阅条件持久化', () => {
  it('添加订阅写入存储并在重建后保留，createdAt 由调用方注入', () => {
    const storage = createMemoryStorage();
    const first = createNotificationStore(storage);
    const created = first.addSubscription(
      { city: '杭州', direction: '数据分析' },
      '2026-12-10T02:00:00.000Z',
    );
    expect(created?.city).toBe('杭州');
    expect(created?.createdAt).toBe('2026-12-10T02:00:00.000Z');

    const second = createNotificationStore(storage);
    expect(second.getSnapshot().subscriptions).toHaveLength(1);
    expect(second.getSnapshot().subscriptions[0].direction).toBe('数据分析');
  });

  it('两个维度都为空时拒绝写入（无信息量的订阅不成立）', () => {
    const store = createNotificationStore(createMemoryStorage());
    expect(store.addSubscription({ city: '', direction: '' }, '2026-12-10T02:00:00.000Z')).toBeNull();
    expect(store.getSnapshot().subscriptions).toHaveLength(0);
  });

  it('相同条件不重复添加，返回已有订阅', () => {
    const store = createNotificationStore(createMemoryStorage());
    const first = store.addSubscription({ city: '杭州', direction: '' }, '2026-12-10T02:00:00.000Z');
    const again = store.addSubscription({ city: ' 杭州 ', direction: '' }, '2026-12-11T02:00:00.000Z');
    expect(again?.id).toBe(first?.id);
    expect(store.getSnapshot().subscriptions).toHaveLength(1);
  });

  it('移除订阅后持久化同步，条件只写本机存储', () => {
    const storage = createMemoryStorage();
    const store = createNotificationStore(storage);
    const created = store.addSubscription({ city: '杭州', direction: '' }, '2026-12-10T02:00:00.000Z');
    store.removeSubscription(created.id);
    expect(store.getSnapshot().subscriptions).toEqual([]);
    expect(createNotificationStore(storage).getSnapshot().subscriptions).toEqual([]);
  });
});

describe('S41 投递状态基线同步', () => {
  it('首次同步返回空基线并持久化当前状态', () => {
    const storage = createMemoryStorage();
    const store = createNotificationStore(storage);
    const previous = store.syncStatuses([
      { id: 'APP-0001', status: '面试中' },
      { id: 'APP-0002', status: '待投递' },
    ]);
    expect(previous).toEqual({});
    expect(store.getSnapshot().statuses).toEqual({ 'APP-0001': '面试中', 'APP-0002': '待投递' });
    expect(createNotificationStore(storage).getSnapshot().statuses['APP-0001']).toBe('面试中');
  });

  it('状态真实变更时返回变更前基线，供组件输出「A → B」', () => {
    const store = createNotificationStore(createMemoryStorage());
    store.syncStatuses([{ id: 'APP-0001', status: '已投递' }]);
    const previous = store.syncStatuses([{ id: 'APP-0001', status: '笔试' }]);
    expect(previous).toEqual({ 'APP-0001': '已投递' });
    expect(store.getSnapshot().statuses).toEqual({ 'APP-0001': '笔试' });
  });

  it('状态未变化时不触发订阅者，避免无意义重渲染', () => {
    const store = createNotificationStore(createMemoryStorage());
    store.syncStatuses([{ id: 'APP-0001', status: '笔试' }]);
    const listener = vi.fn();
    store.subscribe(listener);
    store.syncStatuses([{ id: 'APP-0001', status: '笔试' }]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('脏记录（缺 id / 缺 status）不写入基线', () => {
    const store = createNotificationStore(createMemoryStorage());
    store.syncStatuses([{ id: '', status: '笔试' }, { id: 'APP-9' }, null]);
    expect(store.getSnapshot().statuses).toEqual({});
  });
});

describe('S41 存储异常降级', () => {
  it('getItem/setItem 全部抛错时读写不抛异常，内存快照仍可用', () => {
    const broken = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };
    const store = createNotificationStore(broken);
    expect(store.getSnapshot().readIds).toEqual([]);
    expect(() => store.markRead('x')).not.toThrow();
    expect(store.getSnapshot().readIds).toEqual(['x']);
    expect(() => store.addSubscription({ city: '杭州', direction: '' }, '2026-12-10T02:00:00.000Z')).not.toThrow();
    expect(() => store.syncStatuses([{ id: 'APP-1', status: '笔试' }])).not.toThrow();
  });

  it('坏 JSON 存储内容不影响 store 构造', () => {
    const storage = createMemoryStorage({
      [NOTIFICATION_STORAGE_KEYS.read]: '{bad json',
      [NOTIFICATION_STORAGE_KEYS.subscriptions]: 'null',
      [NOTIFICATION_STORAGE_KEYS.statuses]: '"oops"',
    });
    const store = createNotificationStore(storage);
    expect(store.getSnapshot()).toEqual({ readIds: [], subscriptions: [], statuses: {} });
  });
});
