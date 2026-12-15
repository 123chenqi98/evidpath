/**
 * S58 决策模块共享上下文：
 * 1. 档案就绪判定（纯函数 + 浏览器读取门面）——无档案时页面只展示可核验字段，绝不显示 0 分或假证据；
 * 2. 地址化导航——集群 / 对比页未持有 App 的 navigate 句柄，用 hash + popstate 与浏览器前进后退同构。
 */
import { browserProfileStore } from '@/features/profile/profileStore';

/**
 * 档案可用于评分引擎的前提：存在档案且姓名非空。
 * 与 lib/api.ts 的 readProfileForRequest 口径一致：空白档案不视为可评分档案。
 */
export function isDecisionProfileReady(candidate: unknown): boolean {
  if (!candidate || typeof candidate !== 'object') return false;
  const name = (candidate as { name?: unknown }).name;
  return typeof name === 'string' && name.trim().length > 0;
}

/** 浏览器侧读取：档案库未初始化或存储不可用时一律按「无档案」处理，不抛错 */
export function readDecisionProfileReady(): boolean {
  try {
    const profile = browserProfileStore.init(() => new Date().toISOString()).getProfile();
    return isDecisionProfileReady(profile);
  } catch {
    return false;
  }
}

/** 地址化跳转：pushState 历史条目 + 主动派发 popstate，与点击站内 hash 链接同构 */
export function goToTabHash(hash: string): void {
  if (typeof window === 'undefined') return;
  if (window.location.hash !== hash) {
    window.history.pushState(null, '', hash);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** 去简历解析页完善档案 */
export function goToResume(): void {
  goToTabHash('#/resume');
}
