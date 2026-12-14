// S54 前端认证状态：health → me → 账号档案同步，统一处理登录/注册/退出与账号切换。
// 纪律：
// 1. 认证状态只活在内存；唯一凭据是 HttpOnly Cookie，前端读不到也不持久化 token。
// 2. 登录后把服务端档案写入按 userId 隔离的浏览器档案 key；退出清空该账号缓存并回游客 key。
// 3. epoch 在账号切换时自增，外壳据此重建各页面，旧请求迟到的响应随组件卸载丢弃。
import { useSyncExternalStore } from 'react';
import type { AuthUser, SaveCandidateRequest } from '@/types';
import { exitGuestMode } from '@/features/applications/guestMode';
import { browserProfileStore } from '@/features/profile/profileStore';
import { fetchCurrentCandidate, saveCandidate } from '@/lib/api';
import {
  fetchAuthMe,
  fetchHealth,
  loginRequest,
  logoutRequest,
  registerRequest,
} from './authClient';
import { buildProfilePatch } from './authModel';

export type AuthOverlayMode = 'login' | 'register' | null;

export interface AuthSnapshot {
  /** health/me 是否已完成首轮探测 */
  ready: boolean;
  /** 服务端是否开启账号模式（EVIDPATH_AUTH_ENABLED=1） */
  enabled: boolean;
  storageType: 'memory' | 'sqlite';
  user: AuthUser | null;
  /** 账号切换代数：登录/退出/换号后 +1，外壳用它重建页面清空旧账号状态 */
  epoch: number;
  overlay: AuthOverlayMode;
}

const profileClock = () => new Date().toISOString();

const initialSnapshot: AuthSnapshot = {
  ready: false,
  enabled: false,
  storageType: 'memory',
  user: null,
  epoch: 0,
  overlay: null,
};

let snapshot: AuthSnapshot = initialSnapshot;
const listeners = new Set<() => void>();

/**
 * 账号操作代数：登录/退出/切换账号时递增。
 * 所有 await 之后的落库动作都必须校验自己启动时的代数仍是最新，防止 A 的迟到响应写入 B。
 */
let authGeneration = 0;

export class AuthStaleOperationError extends Error {
  constructor(message = '账号状态已变化，请重试') {
    super(message);
    this.name = 'AuthStaleOperationError';
  }
}

function beginAuthOperation(): number {
  authGeneration += 1;
  return authGeneration;
}

function isCurrentGeneration(generation: number): boolean {
  return generation === authGeneration;
}

function assertCurrentGeneration(generation: number): void {
  if (!isCurrentGeneration(generation)) throw new AuthStaleOperationError();
}

/** 异步回写前的双重校验：代数未变，且仍是同一个账号与同一个账号代数 */
function canWriteProfile(generation: number, userId: string, epoch: number): boolean {
  return (
    isCurrentGeneration(generation) &&
    snapshot.user?.id === userId &&
    snapshot.epoch === epoch
  );
}

function emit() {
  listeners.forEach((listener) => listener());
}

function update(patch: Partial<AuthSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot;
}

export function useAuthSnapshot(): AuthSnapshot {
  return useSyncExternalStore(subscribe, getAuthSnapshot, getAuthSnapshot);
}

let bootstrapPromise: Promise<void> | null = null;

/** 采纳登录用户：清掉上一个账号的浏览器档案缓存，切到该账号 scope，再拉服务端事实档案 */
async function adoptUser(user: AuthUser, generation: number): Promise<void> {
  if (!isCurrentGeneration(generation)) return;
  const previous = snapshot.user;
  if (previous && previous.id !== user.id) {
    browserProfileStore.clearScope(previous.id);
  }
  exitGuestMode();
  browserProfileStore.setScope(user.id);
  update({ user, epoch: snapshot.epoch + 1 });
  const epoch = snapshot.epoch;
  try {
    const response = await fetchCurrentCandidate();
    // 关键：A 的档案请求可能晚于「切到 B」返回，此时绝不能写入 B 的 scoped store
    if (response?.item && canWriteProfile(generation, user.id, epoch)) {
      browserProfileStore.init(profileClock).saveProfile(response.item);
    }
  } catch {
    // 档案拉取失败不阻塞登录：后续简历解析/首页会展示可重试错误，本地缓存仍按账号隔离
  }
}

/** 应用启动时探测一次：未开启账号模式时完全保持旧行为 */
export function initAuth(): Promise<void> {
  if (bootstrapPromise) return bootstrapPromise;
  const generation = beginAuthOperation();
  bootstrapPromise = (async () => {
    try {
      const health = await fetchHealth();
      if (!isCurrentGeneration(generation)) return;
      if (!health.authEnabled) {
        browserProfileStore.setScope(null);
        update({ ready: true, enabled: false, storageType: health.storageType });
        return;
      }
      const me = await fetchAuthMe();
      if (!isCurrentGeneration(generation)) return;
      update({ enabled: true, storageType: health.storageType });
      if (me.authenticated && me.user) {
        await adoptUser(me.user, generation);
      } else {
        browserProfileStore.setScope(null);
      }
      if (isCurrentGeneration(generation)) update({ ready: true });
    } catch {
      if (!isCurrentGeneration(generation)) return;
      // 健康检查失败按「未启用账号」降级，页面继续可用；后端若实际开启，私有请求会返回 401 可见错误
      browserProfileStore.setScope(null);
      update({ ready: true, enabled: false });
    }
  })();
  return bootstrapPromise;
}

export async function loginAccount(username: string, password: string): Promise<AuthUser> {
  const generation = beginAuthOperation();
  const user = await loginRequest(username.trim(), password);
  // 登录请求在途时若用户已退出/切换账号，丢弃这次迟到结果，绝不让状态倒退
  assertCurrentGeneration(generation);
  await adoptUser(user, generation);
  assertCurrentGeneration(generation);
  // ready 也在这里兜底：登录可能发生在首轮 initAuth 的 adopt 期间
  update({ overlay: null, ready: true, enabled: true });
  return user;
}

export async function registerAccount(
  username: string,
  password: string,
  nickname: string,
): Promise<AuthUser> {
  const generation = beginAuthOperation();
  const user = await registerRequest(username.trim(), password, nickname.trim());
  assertCurrentGeneration(generation);
  await adoptUser(user, generation);
  assertCurrentGeneration(generation);
  update({ overlay: null, ready: true, enabled: true });
  return user;
}

export async function logoutAccount(): Promise<void> {
  const generation = beginAuthOperation();
  const current = snapshot.user;
  // 退出失败必须显式失败：不能假装退出而 HttpOnly Cookie 仍可访问服务端数据
  await logoutRequest();
  if (!isCurrentGeneration(generation)) return;
  if (current) {
    browserProfileStore.clearScope(current.id);
  }
  browserProfileStore.setScope(null);
  update({ user: null, epoch: snapshot.epoch + 1, overlay: null });
}

export function openAuthOverlay(mode: Exclude<AuthOverlayMode, null> = 'login'): void {
  if (!snapshot.enabled) return;
  update({ overlay: mode });
}

export function closeAuthOverlay(): void {
  if (snapshot.overlay === null) return;
  update({ overlay: null });
}

/** 把游客本机档案显式导入当前账号：只由用户确认后调用，绝不自动认领 */
export async function importGuestProfileToAccount(): Promise<void> {
  const user = snapshot.user;
  if (!user) throw new Error('请先登录后再导入本机档案');
  const generation = beginAuthOperation();
  const epoch = snapshot.epoch;
  const guest = browserProfileStore.readGuestProfile();
  if (!guest) throw new Error('本机没有可导入的游客档案');
  const saved = await saveCandidate(buildProfilePatch(guest));
  // 导入请求在途时若退出/换号，迟到响应不得写入新账号缓存
  assertCurrentGeneration(generation);
  if (!canWriteProfile(generation, user.id, epoch)) throw new AuthStaleOperationError();
  browserProfileStore.init(profileClock).saveProfile(saved.item);
}

/** 保存求职档案到服务端并回写当前账号的浏览器缓存（登录态专用） */
export async function saveAccountProfile(patch: SaveCandidateRequest): Promise<void> {
  const user = snapshot.user;
  if (!user) return;
  const generation = authGeneration;
  const epoch = snapshot.epoch;
  const saved = await saveCandidate(patch);
  if (!canWriteProfile(generation, user.id, epoch)) throw new AuthStaleOperationError();
  browserProfileStore.init(profileClock).saveProfile(saved.item);
}

/** 手动从服务端刷新档案（跨设备同步入口） */
export async function pullAccountProfile(): Promise<void> {
  const user = snapshot.user;
  if (!user) return;
  const generation = authGeneration;
  const epoch = snapshot.epoch;
  const response = await fetchCurrentCandidate();
  if (!canWriteProfile(generation, user.id, epoch)) throw new AuthStaleOperationError();
  if (response?.item) {
    browserProfileStore.init(profileClock).saveProfile(response.item);
  }
}
