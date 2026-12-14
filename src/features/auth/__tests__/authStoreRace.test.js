// S54 账号异步竞态：迟到的 A 档案绝不能写入 B；退出失败不得假装成功；save/import/pull 需代数守卫。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_A = { id: 'U-a', username: 'alice_01', nickname: 'A' };
const USER_B = { id: 'U-b', username: 'bob_02', nickname: 'B' };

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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(predicate, timeout = 2000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('等待条件超时');
}

function installFetch(handler) {
  const mock = vi.fn(handler);
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** 每次用例都重新加载模块，避免单例状态串联 */
async function loadModules() {
  vi.resetModules();
  const auth = await import('@/features/auth/authStore');
  const profiles = await import('@/features/profile/profileStore');
  return { auth, profiles };
}

describe('S54 authStore 异步竞态', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('登录 A 的档案晚于切到 B 返回：迟到响应被丢弃，B 的档案不被污染', async () => {
    const lateA = deferred();
    let candidateCalls = 0;
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/auth/login') return json({ authenticated: true, user: USER_B });
      if (url === '/api/candidate' && method === 'GET') {
        candidateCalls += 1;
        if (candidateCalls === 1) return lateA.promise;
        return json({ source: 'user_store', edited: false, item: candidate('U-b', 'B 的档案') });
      }
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { auth, profiles } = await loadModules();
    const initPromise = auth.initAuth();
    await waitFor(() => auth.getAuthSnapshot().user?.id === USER_A.id);

    await auth.loginAccount('bob_02', 'password123');
    expect(auth.getAuthSnapshot().user?.id).toBe(USER_B.id);

    lateA.resolve(json({ source: 'user_store', edited: true, item: candidate('U-a', 'A 的迟到档案') }));
    await initPromise;
    await new Promise((resolve) => setTimeout(resolve, 20));

    const store = profiles.browserProfileStore.init(() => '2026-12-14T00:00:00.000Z');
    expect(store.getStorageKey()).toContain(USER_B.id);
    expect(store.getProfile()?.name).toBe('B 的档案');
    expect(store.getProfile()?.name).not.toBe('A 的迟到档案');
  });

  it('退出失败保留登录态并抛错，可重试；成功后清空账号缓存回游客 key', async () => {
    let logoutFails = true;
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/candidate' && method === 'GET') {
        return json({ source: 'user_store', edited: false, item: candidate('U-a', 'A 的档案') });
      }
      if (url === '/api/auth/logout') {
        if (logoutFails) {
          return json({ error: { code: 'internal_error', message: '服务暂不可用' } }, 503);
        }
        return json({ authenticated: false });
      }
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { auth, profiles } = await loadModules();
    await auth.initAuth();
    expect(auth.getAuthSnapshot().user?.id).toBe(USER_A.id);

    await expect(auth.logoutAccount()).rejects.toBeTruthy();
    expect(auth.getAuthSnapshot().user?.id).toBe(USER_A.id);
    expect(profiles.browserProfileStore.init(() => '2026-12-14T00:00:00.000Z').getProfile()?.name).toBe(
      'A 的档案',
    );

    logoutFails = false;
    const epochBefore = auth.getAuthSnapshot().epoch;
    await auth.logoutAccount();
    expect(auth.getAuthSnapshot().user).toBeNull();
    expect(auth.getAuthSnapshot().epoch).toBe(epochBefore + 1);
    expect(profiles.browserProfileStore.getStorageKey()).not.toContain(USER_A.id);
  });

  it('saveAccountProfile 在退出后迟到返回：拒绝写入，游客缓存不留 A 档案', async () => {
    const lateSave = deferred();
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/candidate' && method === 'GET') {
        return json({ source: 'user_store', edited: false, item: candidate('U-a', 'A 的档案') });
      }
      if (url === '/api/candidate' && method === 'PUT') return lateSave.promise;
      if (url === '/api/auth/logout') return json({ authenticated: false });
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { auth, profiles } = await loadModules();
    await auth.initAuth();
    const savePromise = auth.saveAccountProfile({
      name: 'A 的新档案',
      education: '本科',
      cohort: '',
      targetDirections: [],
      preferredCities: [],
      skills: [],
      experiences: [],
    });
    await auth.logoutAccount();
    lateSave.resolve(
      json({ source: 'user_store', edited: true, item: candidate('U-a', 'A 的新档案') }),
    );

    await expect(savePromise).rejects.toMatchObject({ name: 'AuthStaleOperationError' });
    const store = profiles.browserProfileStore.init(() => '2026-12-14T00:00:00.000Z');
    expect(store.getStorageKey()).not.toContain(USER_A.id);
    expect(store.getProfile()).toBeNull();
  });

  it('importGuestProfileToAccount 在退出后迟到返回：拒绝写入游客缓存', async () => {
    const lateImport = deferred();
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/candidate' && method === 'GET') {
        return json({ source: 'user_store', edited: false, item: candidate('U-a', 'A 的档案') });
      }
      if (url === '/api/candidate' && method === 'PUT') return lateImport.promise;
      if (url === '/api/auth/logout') return json({ authenticated: false });
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { auth, profiles } = await loadModules();
    const store = profiles.browserProfileStore.init(() => '2026-12-14T00:00:00.000Z');
    store.saveProfile(candidate('DEMO-1', '游客档案'));
    await auth.initAuth();
    expect(auth.getAuthSnapshot().user?.id).toBe(USER_A.id);

    const importPromise = auth.importGuestProfileToAccount();
    await auth.logoutAccount();
    lateImport.resolve(
      json({ source: 'user_store', edited: true, item: candidate('U-a', '导入后的档案') }),
    );

    await expect(importPromise).rejects.toMatchObject({ name: 'AuthStaleOperationError' });
    expect(profiles.browserProfileStore.getStorageKey()).not.toContain(USER_A.id);
    expect(profiles.browserProfileStore.getProfile()?.name).toBe('游客档案');
  });

  it('pullAccountProfile 在退出后迟到返回：拒绝写入', async () => {
    const latePull = deferred();
    let candidateCalls = 0;
    installFetch(async (url, init = {}) => {
      const method = init.method ?? 'GET';
      if (url === '/api/health') return json({ authEnabled: true, storageType: 'sqlite' });
      if (url === '/api/auth/me') return json({ authenticated: true, user: USER_A });
      if (url === '/api/candidate' && method === 'GET') {
        candidateCalls += 1;
        if (candidateCalls === 1) {
          return json({ source: 'user_store', edited: false, item: candidate('U-a', 'A 的档案') });
        }
        return latePull.promise;
      }
      if (url === '/api/auth/logout') return json({ authenticated: false });
      throw new Error(`unexpected fetch: ${method} ${url}`);
    });

    const { auth, profiles } = await loadModules();
    await auth.initAuth();
    const pullPromise = auth.pullAccountProfile();
    await auth.logoutAccount();
    latePull.resolve(
      json({ source: 'user_store', edited: true, item: candidate('U-a', 'A 的刷新档案') }),
    );

    await expect(pullPromise).rejects.toMatchObject({ name: 'AuthStaleOperationError' });
    expect(profiles.browserProfileStore.getStorageKey()).not.toContain(USER_A.id);
    expect(profiles.browserProfileStore.getProfile()).toBeNull();
  });
});
