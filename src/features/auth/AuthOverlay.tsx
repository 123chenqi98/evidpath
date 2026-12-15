// S54 登录 / 注册覆盖层：真实可进入的表单页，提交中有状态、错误可见、可返回浏览岗位。
// 纪律：
// 1. 表单只收集用户名/密码/昵称；用户名用于登录，不冒充已验证邮箱。
// 2. 成功后 overlay 由 authStore 关闭，当前页面（tab/hash）保持不变，保留登录前意图。
// 3. 错误只展示服务端统一文案，不在前端区分账号是否存在。
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { authErrorMessage, validateLoginForm, validateRegisterForm } from './authModel';
import {
  closeAuthOverlay,
  loginAccount,
  openAuthOverlay,
  registerAccount,
  useAuthSnapshot,
} from './authStore';

export function AuthOverlay() {
  const auth = useAuthSnapshot();
  const mode = auth.overlay;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const usernameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mode === null) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [mode]);

  useEffect(() => {
    if (mode === null) return;
    const timer = window.setTimeout(() => usernameRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [mode]);

  useEffect(() => {
    if (mode === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) closeAuthOverlay();
      if (event.key !== 'Tab') return;
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled)',
      );
      if (!controls?.length) {
        event.preventDefault();
        return;
      }
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, busy]);

  if (mode === null) return null;

  const isRegister = mode === 'register';
  // S56：账号服务未启用时仍可打开本覆盖层，但只做说明、禁止提交，绝不伪造登录成功
  const serviceDisabled = !auth.enabled;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || serviceDisabled) return;
    const validation = isRegister
      ? validateRegisterForm({ username, password, nickname })
      : validateLoginForm({ username, password });
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isRegister) {
        await registerAccount(username, password, nickname);
      } else {
        await loginAccount(username, password);
      }
      setPassword('');
    } catch (err: unknown) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: 'login' | 'register') {
    if (busy || next === mode) return;
    setError(null);
    // 保留已填用户名，方便从登录切到注册
    openAuthOverlay(next);
  }

  return (
    <div className="auth-overlay" role="presentation">
      <div className="auth-backdrop" aria-hidden="true" onClick={() => !busy && closeAuthOverlay()} />
      <section
        ref={dialogRef}
        className="auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
      >
        <header className="auth-dialog-head">
          <div>
            <h2 id="auth-dialog-title">{isRegister ? '创建账号' : '登录循岗'}</h2>
            <p>保存你的简历与投递进度，换台设备也能继续。</p>
          </div>
          <button
            type="button"
            className="auth-close"
            aria-label="关闭登录窗口"
            disabled={busy}
            onClick={closeAuthOverlay}
          >
            ×
          </button>
        </header>

        <div className="auth-tabs" role="tablist" aria-label="登录或注册">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            className={!isRegister ? 'auth-tab auth-tab-active' : 'auth-tab'}
            disabled={busy}
            onClick={() => switchMode('login')}
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            className={isRegister ? 'auth-tab auth-tab-active' : 'auth-tab'}
            disabled={busy}
            onClick={() => switchMode('register')}
          >
            注册
          </button>
        </div>

        {serviceDisabled && (
          <p className="auth-note auth-note-disabled" role="status">
            服务端未启用账号服务，当前版本只能使用本机档案与投递记录；账号登录暂不可用。
          </p>
        )}

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="auth-field">
            <span className="auth-label">用户名</span>
            <input
              ref={usernameRef}
              className="auth-input"
              name="username"
              autoComplete="username"
              maxLength={24}
              value={username}
              disabled={busy || serviceDisabled}
              placeholder="3–24 位字母、数字或下划线"
              onChange={(event) => setUsername(event.target.value)}
            />
          </label>
          {isRegister && (
            <label className="auth-field">
              <span className="auth-label">昵称（可选）</span>
              <input
                className="auth-input"
                name="nickname"
                autoComplete="nickname"
                maxLength={32}
                value={nickname}
                disabled={busy || serviceDisabled}
                placeholder="希望我们怎么称呼你"
                onChange={(event) => setNickname(event.target.value)}
              />
            </label>
          )}
          <label className="auth-field">
            <span className="auth-label">密码</span>
            <input
              className="auth-input"
              name="password"
              type="password"
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              maxLength={128}
              value={password}
              disabled={busy || serviceDisabled}
              placeholder={isRegister ? '至少 8 位' : '请输入密码'}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>

          <p className="auth-note">
            请妥善保管用户名和密码，暂不支持自助找回。无需登录也可以浏览岗位、解析简历。
          </p>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="auth-actions">
            <button type="submit" className="auth-submit" disabled={busy || serviceDisabled}>
              {busy ? (isRegister ? '注册中…' : '登录中…') : isRegister ? '注册并登录' : '登录'}
            </button>
            <button
              type="button"
              className="auth-secondary"
              disabled={busy}
              onClick={closeAuthOverlay}
            >
              返回浏览岗位
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
