// S62 前端登录门禁与会话失效：401 → 登录引导（而不是 401 错误块）→ 登录后继续原操作。
// 覆盖：
// 1. needsLoginGate 纯函数口径（探测未完成不闪烁、未启用账号不拦截）；
// 2. 私有接口 401 后登录态清空、账号档案不残留、页面回到登录引导；
// 3. 未登录时的 401 不反复刷新 epoch；
// 4. 重新登录后同一页面请求即恢复（不跳首页、不改地址）。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_A = { id: 'U-gate-a', username: 'gate_alice', nickname: 'A' };

function candidate(id, name) {
  return {
    id,
    name,
    targetDirections: [],
    preferredCities: [],
    education: '本科',
    cohort: '',
    skills: [],
    experiences: [],
    source: { isFictional: false, label: '账号个人档案' },
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function unauthorized() {
  return json({ error: { code: 'auth_required', message: '请先登录后使用该功能' } }, 401);
}

function installFetch(handler) {
  const mock = vi.fn(handler);
  vi.stubGlobal('fetch', mock);
  return mock;
}

async function loadModules() {
  vi.resetModules();
  const api = await import('@/lib/api');
  const auth = await import('@/features/auth/authStore');
  const model = await import('@/features/auth/authModel');
  const profiles = await import('@/features/profile/profileStore');
  return { api, auth, model, profiles };
}

describe('S62 私有页登录门禁与会话失效', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('needsLoginGate：仅「探测完成 + 账号模式开启 + 未登录」命中', async () => {
    const { model } = await loadModules();
    expect(model.needsLoginGate({ ready: false, enabled: true, user: null })).toBe(false);
    expect(model.needsLoginGate({ ready: true, enabled: false, user: null })).toBe(false);
    expect(model.needsLoginGate({ ready: true, enabled: true, user: null })).toBe(true);
    expect(model.needsLoginGate({ ready: true, enabled: true, user: USER_A })).toBe(false);
  });

  it('私有接口 401：清空登录态与账号档案，回到登录引导；重新登录后原页面请求恢复', async () => {
    let unauthorizedMode = false;
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/candidate' && method === 'GET') {
        return json({ source: 'user_store', edited: true, item: candidate(USER_A.id, 'A 的账号档案') });
      }
      if (url === '/api/auth/login') return json({ authenticated: true, user: USER_A });
      if (url === '/api/applications') {
        if (unauthorizedMode) return unauthorized();
        return json({ source: 'user_store', count: 2, items: [{ id: 'APP-0001' }, { id: 'APP-0002' }] });
      }
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { api, auth, model, profiles } = await loadModules();
    await auth.initAuth();
    expect(auth.getAuthSnapshot().user?.id).toBe(USER_A.id);
    expect(model.needsLoginGate(auth.getAuthSnapshot())).toBe(false);
    expect(profiles.browserProfileStore.getProfile()?.name).toBe('A 的账号档案');
    const epochBefore = auth.getAuthSnapshot().epoch;

    // 会话在页面停留期间失效：私有接口返回 401 auth_required
    unauthorizedMode = true;
    await expect(api.fetchApplications()).rejects.toMatchObject({ code: 'auth_required' });

    const afterExpiry = auth.getAuthSnapshot();
    expect(afterExpiry.user).toBeNull();
    expect(afterExpiry.epoch).toBe(epochBefore + 1);
    // 页面据同一口径改渲染登录引导，而不是 401 错误块
    expect(model.needsLoginGate(afterExpiry)).toBe(true);
    // 登录浮层状态不被改动（登录引导由页面自身渲染，不强行弹窗、不改地址）
    expect(afterExpiry.overlay).toBeNull();
    // 该账号的浏览器档案缓存不残留到游客作用域
    expect(profiles.browserProfileStore.getStorageKey()).not.toContain(USER_A.id);
    expect(profiles.browserProfileStore.getProfile()).toBeNull();

    // 重新登录后同一页面（原 tab 未变）重取数据即恢复，继续原操作
    unauthorizedMode = false;
    await auth.loginAccount('gate_alice', 'password123');
    expect(model.needsLoginGate(auth.getAuthSnapshot())).toBe(false);
    const restored = await api.fetchApplications();
    expect(restored.count).toBe(2);
  });

  it('未登录状态下的 401 不刷新 epoch，避免登录引导反复重建页面', async () => {
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: false, user: null });
      if (url === '/api/applications') return unauthorized();
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { api, auth, model } = await loadModules();
    await auth.initAuth();
    expect(model.needsLoginGate(auth.getAuthSnapshot())).toBe(true);
    const epochBefore = auth.getAuthSnapshot().epoch;

    await expect(api.fetchApplications()).rejects.toMatchObject({ code: 'auth_required' });
    expect(auth.getAuthSnapshot().epoch).toBe(epochBefore);
    expect(auth.getAuthSnapshot().user).toBeNull();
  });
});
