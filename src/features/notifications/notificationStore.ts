// S41 站内消息已读 / 订阅 / 投递状态基线持久化。
// 纪律：
// 1. 存储只用 localStorage，key 前缀固定 evidpath:notifications:v1:（三个 key 见 NOTIFICATION_STORAGE_KEYS）；
//    所有读写全程 try/catch，隐私模式/配额失败静默降级，绝不抛错。
// 2. 复用 onboardingStore 的 createBrowserStorage（localStorage 优先 + 内存兜底），禁止复制第二套实现；
//    测试经 createMemoryStorage 注入。
// 3. 核心逻辑写成不依赖 DOM 的纯函数/工厂，node 环境可直接单测；本模块不产生时间，createdAt 由组件注入。
import { useSyncExternalStore } from 'react';
import { createBrowserStorage, type OnboardingStorage } from '@/features/onboarding/onboardingStore';
import type { NotificationSubscription } from './notificationModel';

export const NOTIFICATION_STORAGE_KEYS = {
  /** 已读提醒 id 列表（JSON 数组） */
  read: 'evidpath:notifications:v1:read',
  /** 岗位订阅条件列表（JSON 数组） */
  subscriptions: 'evidpath:notifications:v1:subscriptions',
  /** 上次同步的投递状态基线（JSON 对象 appId → status），用于识别真实状态变更 */
  statuses: 'evidpath:notifications:v1:statuses',
} as const;

/** 已读 id 上限：超出后保留最近写入的 200 条，避免存储无界增长 */
export const READ_IDS_LIMIT = 200;

export interface NotificationsSnapshot {
  readIds: string[];
  subscriptions: NotificationSubscription[];
  statuses: Record<string, string>;
}

export interface SubscriptionDraft {
  city: string;
  direction: string;
}

export interface NotificationStore {
  getSnapshot(): NotificationsSnapshot;
  subscribe(listener: () => void): () => void;
  markRead(id: string): void;
  markManyRead(ids: readonly string[]): void;
  addSubscription(draft: SubscriptionDraft, createdAt: string): NotificationSubscription | null;
  removeSubscription(id: string): void;
  /** 用最新一次拉取的投递记录刷新基线；返回刷新前的基线，供本次变更对比使用 */
  syncStatuses(applications: readonly { id?: string; status?: string }[]): Record<string, string>;
}

/* ------------------------------ 纯解析函数（无 DOM） ------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 坏 JSON / 非数组 / 非字符串项：逐项丢弃，绝不让脏数据进入已读集合 */
export function parseReadIds(raw: string | null): string[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && item.length > 0 && !ids.includes(item)) ids.push(item);
    }
    return ids.slice(-READ_IDS_LIMIT);
  } catch {
    return [];
  }
}

/** 订阅条件解析：字段缺失/类型不符的条目整条丢弃，绝不带脏数据进列表 */
export function parseSubscriptions(raw: string | null): NotificationSubscription[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const list: NotificationSubscription[] = [];
    for (const item of parsed) {
      if (!isRecord(item)) continue;
      if (typeof item.id !== 'string' || item.id.length === 0) continue;
      if (typeof item.city !== 'string' || typeof item.direction !== 'string') continue;
      if (typeof item.createdAt !== 'string') continue;
      if (!item.city && !item.direction) continue;
      list.push({ id: item.id, city: item.city, direction: item.direction, createdAt: item.createdAt });
    }
    return list;
  } catch {
    return [];
  }
}

/** 状态基线解析：只保留「字符串 → 字符串」的键值对 */
export function parseStatuses(raw: string | null): Record<string, string> {
  if (typeof raw !== 'string' || raw.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const statuses: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.length > 0) statuses[key] = value;
    }
    return statuses;
  } catch {
    return {};
  }
}

/* ------------------------------ store 工厂 ------------------------------ */

export function createNotificationStore(storage: OnboardingStorage): NotificationStore {
  const listeners = new Set<() => void>();

  function readRaw(key: string): string | null {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeRaw(key: string, value: string): void {
    try {
      storage.setItem(key, value);
    } catch {
      // 隐私模式/配额失败：当次会话仍以内存快照工作，不抛错
    }
  }

  let snapshot: NotificationsSnapshot = {
    readIds: parseReadIds(readRaw(NOTIFICATION_STORAGE_KEYS.read)),
    subscriptions: parseSubscriptions(readRaw(NOTIFICATION_STORAGE_KEYS.subscriptions)),
    statuses: parseStatuses(readRaw(NOTIFICATION_STORAGE_KEYS.statuses)),
  };

  function update(next: NotificationsSnapshot): void {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }

  function sameIds(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((id, index) => id === right[index]);
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    markRead(id) {
      const key = typeof id === 'string' ? id.trim() : '';
      if (!key || snapshot.readIds.includes(key)) return;
      const readIds = [...snapshot.readIds, key].slice(-READ_IDS_LIMIT);
      writeRaw(NOTIFICATION_STORAGE_KEYS.read, JSON.stringify(readIds));
      update({ ...snapshot, readIds });
    },

    markManyRead(ids) {
      const incoming = Array.isArray(ids) ? ids : [];
      const merged = [...snapshot.readIds];
      for (const id of incoming) {
        if (typeof id !== 'string' || id.length === 0) continue;
        if (!merged.includes(id)) merged.push(id);
      }
      const readIds = merged.slice(-READ_IDS_LIMIT);
      if (sameIds(readIds, snapshot.readIds)) return;
      writeRaw(NOTIFICATION_STORAGE_KEYS.read, JSON.stringify(readIds));
      update({ ...snapshot, readIds });
    },

    addSubscription(draft, createdAt) {
      const city = typeof draft?.city === 'string' ? draft.city.trim() : '';
      const direction = typeof draft?.direction === 'string' ? draft.direction.trim() : '';
      // 两个维度都不限的订阅没有信息量，拒绝写入
      if (!city && !direction) return null;

      const existing = snapshot.subscriptions.find(
        (item) => item.city === city && item.direction === direction,
      );
      if (existing) return existing;

      const stamp = typeof createdAt === 'string' && createdAt.length > 0 ? createdAt : '';
      const id = `sub:${city}|${direction}|${stamp || snapshot.subscriptions.length}`;
      const subscription: NotificationSubscription = { id, city, direction, createdAt: stamp };
      const subscriptions = [...snapshot.subscriptions, subscription];
      writeRaw(NOTIFICATION_STORAGE_KEYS.subscriptions, JSON.stringify(subscriptions));
      update({ ...snapshot, subscriptions });
      return subscription;
    },

    removeSubscription(id) {
      if (typeof id !== 'string' || !id) return;
      const subscriptions = snapshot.subscriptions.filter((item) => item.id !== id);
      if (subscriptions.length === snapshot.subscriptions.length) return;
      writeRaw(NOTIFICATION_STORAGE_KEYS.subscriptions, JSON.stringify(subscriptions));
      update({ ...snapshot, subscriptions });
    },

    syncStatuses(applications) {
      const previous = snapshot.statuses;
      const list = Array.isArray(applications) ? applications : [];
      const statuses: Record<string, string> = {};
      for (const app of list) {
        if (!app || typeof app.id !== 'string' || !app.id) continue;
        if (typeof app.status !== 'string' || app.status.length === 0) continue;
        statuses[app.id] = app.status;
      }

      const keys = Object.keys(statuses);
      const unchanged =
        keys.length === Object.keys(previous).length &&
        keys.every((key) => previous[key] === statuses[key]);
      if (unchanged) return previous;

      writeRaw(NOTIFICATION_STORAGE_KEYS.statuses, JSON.stringify(statuses));
      update({ ...snapshot, statuses });
      return previous;
    },
  };
}

/* ------------------------------ 默认单例与 React 绑定 ------------------------------ */

const defaultStore = createNotificationStore(createBrowserStorage());

export function useNotificationsSnapshot(): NotificationsSnapshot {
  return useSyncExternalStore(defaultStore.subscribe, defaultStore.getSnapshot);
}

/** 供组件在异步回调里读取当前快照（不订阅渲染） */
export function readNotificationsSnapshot(): NotificationsSnapshot {
  return defaultStore.getSnapshot();
}

export function markNotificationRead(id: string): void {
  defaultStore.markRead(id);
}

export function markNotificationsRead(ids: readonly string[]): void {
  defaultStore.markManyRead(ids);
}

export function addNotificationSubscription(
  draft: SubscriptionDraft,
  createdAt: string,
): NotificationSubscription | null {
  return defaultStore.addSubscription(draft, createdAt);
}

export function removeNotificationSubscription(id: string): void {
  defaultStore.removeSubscription(id);
}

export function syncApplicationStatuses(
  applications: readonly { id?: string; status?: string }[],
): Record<string, string> {
  return defaultStore.syncStatuses(applications);
}
