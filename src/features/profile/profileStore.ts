// S28a 浏览器本地档案库：一浏览器一份 Candidate 档案，事实源由服务端单例下沉到本机存储。
// 纪律：
// 1. 存储工厂 import 复用 onboardingStore 的 createBrowserStorage（localStorage 优先、try/catch
//    静默降级内存 Map、模块加载期不碰 localStorage），禁止复制第二套存储实现；测试经 createMemoryStorage 注入。
// 2. 固定 key evidpath:profile:v1:current，禁止散落硬编码；信封 { version, savedAt, candidate }。
// 3. savedAt 只来自构造参数注入的 clock()：本模块严禁引用 Date（纯函数可测，时间来源可替换）。
// 4. 所有读写包 try/catch，隐私模式/配额失败静默降级，绝不产生未捕获异常；
//    parseProfile 对坏 JSON / version 不符 / candidate 残缺一律安全返回 null。
// 5. browserProfileStore 懒构造：模块加载期不碰 localStorage，clock 由组件层 init 注入。
import type { Candidate, ExperienceItem } from '@/types';
import { createBrowserStorage, type OnboardingStorage } from '@/features/onboarding/onboardingStore';

/** 本地档案固定存储 key（v1 命名空间，后续信封升级按版本号隔离） */
export const PROFILE_STORAGE_KEY = 'evidpath:profile:v1:current';

/** S54 账号档案命名空间：登录后按 userId 隔离，未登录仍使用上面的固定 key */
export const PROFILE_ACCOUNT_KEY_PREFIX = 'evidpath:profile:v1:user:';

/** 给定账号 scope 的计算 key；null/undefined 代表未登录的本机档案 */
export function profileStorageKeyForScope(scope: string | null | undefined): string {
  if (!scope) return PROFILE_STORAGE_KEY;
  return `${PROFILE_ACCOUNT_KEY_PREFIX}${encodeURIComponent(scope)}`;
}

/** 信封结构版本号；version 不符的历史/脏数据 parse 时安全丢弃 */
export const PROFILE_ENVELOPE_VERSION = 1;

/** 持久化信封：version/savedAt 是存储包装，不进 Candidate 类型 */
export interface ProfileEnvelope {
  version: typeof PROFILE_ENVELOPE_VERSION;
  savedAt: string;
  candidate: Candidate;
}

/** 时钟由调用方注入（组件层给 ISO 字符串，测试给固定值），模块自身不产生时间 */
export type ProfileClock = () => string;

export interface ProfileStoreDeps {
  storage: OnboardingStorage;
  clock: ProfileClock;
  /** 当前账号 scope 对应的存储 key；缺省为本机固定 key */
  storageKey?: () => string;
}

export interface ProfileStore {
  getProfile(): Candidate | null;
  saveProfile(candidate: Candidate): void;
  clearProfile(): void;
  hasLocalProfile(): boolean;
  subscribe(listener: () => void): () => void;
  /** 当前生效的存储 key（账号隔离后为 evidpath:profile:v1:user:<id>） */
  getStorageKey(): string;
  /** 切换底层存储 key 并通知订阅者重读（登录/退出时由认证 store 调用） */
  useStorageKey(key: string): void;
}

/* ------------------------------ 纯函数（无 DOM、无 Date） ------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isExperienceShape(value: unknown): value is ExperienceItem {
  if (!isRecord(value)) return false;
  return (
    typeof value.kind === 'string' &&
    typeof value.name === 'string' &&
    typeof value.role === 'string' &&
    typeof value.period === 'string' &&
    typeof value.description === 'string' &&
    isStringArray(value.metrics)
  );
}

/** Candidate 结构完整性守卫：必填字段缺失/类型不符一律视为残缺脏数据 */
export function isCandidateShape(value: unknown): value is Candidate {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.education === 'string' &&
    typeof value.cohort === 'string' &&
    isRecord(value.source) &&
    typeof value.source.isFictional === 'boolean' &&
    typeof value.source.label === 'string' &&
    isStringArray(value.targetDirections) &&
    isStringArray(value.preferredCities) &&
    isStringArray(value.skills) &&
    Array.isArray(value.experiences) &&
    value.experiences.every(isExperienceShape)
  );
}

export function serializeProfile(envelope: ProfileEnvelope): string {
  return JSON.stringify(envelope);
}

/** 坏 JSON / 空串 / version 不符 / savedAt 异常 / candidate 残缺：一律返回 null，绝不抛错 */
export function parseProfile(raw: string | null): Candidate | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.version !== PROFILE_ENVELOPE_VERSION) return null;
    if (typeof parsed.savedAt !== 'string' || parsed.savedAt.length === 0) return null;
    if (!isCandidateShape(parsed.candidate)) return null;
    return parsed.candidate;
  } catch {
    return null;
  }
}

/* ------------------------------ store 工厂与订阅 ------------------------------ */

export function createProfileStore({ storage, clock, storageKey }: ProfileStoreDeps): ProfileStore {
  const listeners = new Set<() => void>();
  let overrideKey: string | null = null;

  function currentKey(): string {
    return overrideKey ?? (storageKey ? storageKey() : PROFILE_STORAGE_KEY);
  }

  function emitChange() {
    listeners.forEach((listener) => listener());
  }

  function safeRead(): string | null {
    try {
      return storage.getItem(currentKey());
    } catch {
      return null;
    }
  }

  function getProfile(): Candidate | null {
    return parseProfile(safeRead());
  }

  function hasLocalProfile(): boolean {
    return getProfile() !== null;
  }

  function saveProfile(candidate: Candidate): void {
    try {
      const envelope: ProfileEnvelope = {
        version: PROFILE_ENVELOPE_VERSION,
        savedAt: clock(),
        candidate,
      };
      storage.setItem(currentKey(), serializeProfile(envelope));
    } catch {
      // 隐私模式/配额失败：静默降级，当次会话由组件内存 state 接管，不抛错
    }
    emitChange();
  }

  function clearProfile(): void {
    try {
      storage.removeItem(currentKey());
    } catch {
      // 存储异常不阻塞订阅通知
    }
    emitChange();
  }

  function getStorageKey(): string {
    return currentKey();
  }

  function useStorageKey(key: string): void {
    if (overrideKey === key) return;
    overrideKey = key;
    emitChange();
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    getProfile,
    saveProfile,
    clearProfile,
    hasLocalProfile,
    subscribe,
    getStorageKey,
    useStorageKey,
  };
}

/* ------------------------------ 浏览器懒构造单例 ------------------------------ */

export interface BrowserProfileStore extends ProfileStore {
  /**
   * 组件层注入时钟并完成懒构造；幂等，首次注入后锁定，之后调用返回同一单例。
   * 模块加载期与门面构造期均不触碰 localStorage。
   */
  init(clock: ProfileClock): ProfileStore;
  /** S54 账号切换：scope=null 回本机 key，否则切到该用户独立 key，并通知订阅者重读 */
  setScope(scope: string | null): void;
  /** 清除指定 scope 的浏览器档案缓存（退出登录/换号时调用，不影响本机档案） */
  clearScope(scope: string | null): void;
  /** 读取本机 key 的档案：仅用于登录后「显式导入本机档案」入口，绝不自动上传 */
  readGuestProfile(): Candidate | null;
}

let browserStore: ProfileStore | null = null;
let browserScope: string | null = null;
// 共用同一个 storage 实例：隐私模式降级到内存 Map 时，读写与清除仍指向同一份数据
let browserStorage: OnboardingStorage | null = null;

function resolveBrowserStorage(): OnboardingStorage {
  if (!browserStorage) browserStorage = createBrowserStorage();
  return browserStorage;
}

function resolveBrowserStore(): ProfileStore {
  if (!browserStore) {
    throw new Error('browserProfileStore 尚未初始化：请先调用 init(clock) 注入时钟');
  }
  return browserStore;
}

/**
 * 浏览器单例门面：导出时不构造内部 store，首次 init 才创建 createBrowserStorage，
 * 因此模块加载期不会触碰 localStorage；clock 只能来自组件层，本模块不引用 Date。
 */
export const browserProfileStore: BrowserProfileStore = {
  init(clock) {
    if (!browserStore) {
      browserStore = createProfileStore({
        storage: resolveBrowserStorage(),
        clock,
        storageKey: () => profileStorageKeyForScope(browserScope),
      });
    }
    return browserStore;
  },
  setScope(scope) {
    const next = scope ?? null;
    if (browserScope === next) return;
    browserScope = next;
    if (browserStore) browserStore.useStorageKey(profileStorageKeyForScope(next));
  },
  clearScope(scope) {
    const key = profileStorageKeyForScope(scope);
    if (browserStore && browserStore.getStorageKey() === key) {
      // 当前生效的就是这个 scope：走 clearProfile 一并通知订阅者立即回到空态
      browserStore.clearProfile();
      return;
    }
    try {
      resolveBrowserStorage().removeItem(key);
    } catch {
      // 隐私模式/配额失败静默降级
    }
  },
  readGuestProfile() {
    try {
      return parseProfile(resolveBrowserStorage().getItem(PROFILE_STORAGE_KEY));
    } catch {
      return null;
    }
  },
  getProfile() {
    return resolveBrowserStore().getProfile();
  },
  saveProfile(candidate) {
    resolveBrowserStore().saveProfile(candidate);
  },
  clearProfile() {
    resolveBrowserStore().clearProfile();
  },
  hasLocalProfile() {
    return resolveBrowserStore().hasLocalProfile();
  },
  subscribe(listener) {
    return resolveBrowserStore().subscribe(listener);
  },
  getStorageKey() {
    return profileStorageKeyForScope(browserScope);
  },
  useStorageKey(key) {
    resolveBrowserStore().useStorageKey(key);
  },
};
