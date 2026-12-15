// S54 顶栏账号入口：未登录显示「登录 / 注册」，已登录显示昵称与退出。
// S56 起入口常驻：服务端未启用账号服务时仍显示入口，由覆盖层说明禁用原因，绝不伪造登录成功。
import { useState } from 'react';
import { logoutAccount, openAuthOverlay, useAuthSnapshot } from './authStore';
import { authErrorMessage } from './authModel';

export function AuthEntry() {
  const auth = useAuthSnapshot();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!auth.ready) {
    return (
      <span className="auth-entry auth-entry-pending" role="status">
        账号…
      </span>
    );
  }

  if (auth.enabled && auth.user) {
    return (
      <div className="auth-entry">
        <span className="auth-user-chip" title={`已登录：${auth.user.username}`}>
          <span className="auth-user-name">{auth.user.nickname || auth.user.username}</span>
          <span className="auth-user-sub">@{auth.user.username}</span>
        </span>
        {error && (
          <span className="auth-entry-error" role="alert" title={error}>
            退出失败，请重试
          </span>
        )}
        <button
          type="button"
          className="auth-entry-btn"
          disabled={busy}
          onClick={() => {
            setError(null);
            setBusy(true);
            // 退出失败不能当成功：保留登录态并明确提示，避免 HttpOnly Cookie 仍可用却显示已退出
            logoutAccount()
              .catch((err: unknown) => setError(authErrorMessage(err)))
              .finally(() => setBusy(false));
          }}
        >
          {busy ? '退出中…' : '退出'}
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="auth-entry-btn auth-entry-login"
      title={auth.enabled ? undefined : '服务端未启用账号服务'}
      onClick={() => openAuthOverlay('login')}
    >
      登录 / 注册
    </button>
  );
}
