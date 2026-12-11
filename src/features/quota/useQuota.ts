// S44 免费额度：React 订阅钩子，把 quotaStore 的稳定快照接到组件上。
// 纪律：只读快照，不做任何计数动作；计数只发生在助手拿到真实模型回答处。
import { useSyncExternalStore } from 'react';
import { getQuotaSnapshot, subscribeQuota } from './quotaStore';
import type { QuotaSnapshot } from './quotaModel';

export function useQuotaSnapshot(): QuotaSnapshot {
  return useSyncExternalStore(subscribeQuota, getQuotaSnapshot, getQuotaSnapshot);
}
