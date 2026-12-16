// S62 会话失效广播：私有接口返回 401 auth_required 时由 api 层广播，authStore 订阅后降级为未登录。
// 纪律：
// 1. 只做一次性内存广播，不持有 token、不写任何存储键、不碰路由（页面保持原 tab，登录后继续原操作）；
// 2. 本模块不 import 任何其它模块，避免与 lib/api 形成循环依赖；
// 3. 单个订阅者抛错不影响其它订阅者，也不改变原请求的错误抛出。
type AuthRequiredListener = () => void;

const listeners = new Set<AuthRequiredListener>();

export function subscribeAuthRequired(listener: AuthRequiredListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyAuthRequired(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // 订阅者异常不得影响请求本身的错误处理
    }
  }
}
