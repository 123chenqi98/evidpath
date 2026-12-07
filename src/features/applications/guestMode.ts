// 游客模式：零门槛演示入口，不是鉴权。
// 纪律：纯内存会话标记，禁止 localStorage / cookie / token；刷新页面标记即消失，
// 服务端持有的投递内存数据不受影响。
import { useSyncExternalStore } from 'react';

let guestMode = false;
const listeners = new Set<() => void>();

function emitChange() {
  listeners.forEach((listener) => listener());
}

export function enterGuestMode(): void {
  if (!guestMode) {
    guestMode = true;
    emitChange();
  }
}

export function exitGuestMode(): void {
  if (guestMode) {
    guestMode = false;
    emitChange();
  }
}

export function isGuestMode(): boolean {
  return guestMode;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React 订阅钩子：组件随游客标记增减而重渲染 */
export function useGuestMode(): boolean {
  return useSyncExternalStore(subscribe, isGuestMode);
}
