// S44 免费额度：本机配额计数器（存储 + 订阅），供页眉入口与助手共享同一份内存态。
// 纪律：
// 1. 只写 evidpath:quota:v1:used 一个键，全程 try/catch；隐私模式/配额失败降级为本次会话内存值，绝不抛错。
// 2. 存储实现复用 assistantPrefs 的 createBrowserStorage（不复制第二套存储实现），
//    且默认实例惰性构造：模块加载期不触碰 localStorage。
// 3. 本模块不判定「什么时候该计数」，只提供 recordUse；触发点唯一，在助手拿到模型回答处，
//    避免多处调用造成虚增。
import { createBrowserStorage } from '@/features/assistant/assistantPrefs';
import {
  FREE_QUOTA_TOTAL,
  computeQuotaSnapshot,
  incrementQuotaUsed,
  readQuotaUsed,
  type QuotaSnapshot,
  type QuotaStorage,
} from './quotaModel';

/** 配额计数器：getSnapshot 返回稳定引用，可直接喂给 useSyncExternalStore */
export interface QuotaCounter {
  getSnapshot(): QuotaSnapshot;
  subscribe(listener: () => void): () => void;
  recordUse(): QuotaSnapshot;
}

/**
 * 构造计数器：初始值从存储读取（刷新后保留），recordUse 先落盘再通知订阅者。
 * storage 以接口注入，node 环境用纯内存 Map 即可单测，不碰真实 localStorage。
 */
export function createQuotaCounter(
  storage: QuotaStorage,
  total: number = FREE_QUOTA_TOTAL,
): QuotaCounter {
  let snapshot = computeQuotaSnapshot(readQuotaUsed(storage), total);
  const listeners = new Set<() => void>();

  return {
    getSnapshot() {
      return snapshot;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    recordUse() {
      snapshot = computeQuotaSnapshot(incrementQuotaUsed(storage), total);
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch {
          // 单个订阅者异常不影响其它订阅者，也不影响助手回答流程
        }
      }
      return snapshot;
    },
  };
}

let defaultCounter: QuotaCounter | null = null;

/** 默认单例：首次访问时才构造，模块加载期零存储访问 */
function counter(): QuotaCounter {
  if (!defaultCounter) {
    defaultCounter = createQuotaCounter(createBrowserStorage());
  }
  return defaultCounter;
}

export function getQuotaSnapshot(): QuotaSnapshot {
  return counter().getSnapshot();
}

export function subscribeQuota(listener: () => void): () => void {
  return counter().subscribe(listener);
}

/** 唯一计数入口：一次真实模型回答调用一次 */
export function recordQuotaUse(): QuotaSnapshot {
  return counter().recordUse();
}
