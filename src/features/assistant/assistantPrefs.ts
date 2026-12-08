// S11 助手偏好存储：只持久化两个提示偏好，聊天记录绝不落盘。
// 纪律：
// 1. localStorage 仅允许 evidpath:assistant:v1:hintDismissed 与 evidpath:assistant:v1:firstOpenDone 两个 key；
//    所有存储访问全程 try/catch，隐私模式/配额失败降级内存态，绝不抛错。
// 2. 存储以接口注入，node 环境可直接单测；默认浏览器存储在调用时才触碰 localStorage。
// 3. 与 S10 onboarding store、guestMode 机制相互独立，禁止合并。

export const ASSISTANT_STORAGE_KEYS = {
  hintDismissed: 'evidpath:assistant:v1:hintDismissed',
  firstOpenDone: 'evidpath:assistant:v1:firstOpenDone',
} as const;

export interface AssistantStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AssistantPrefs {
  hintDismissed: boolean;
  firstOpenDone: boolean;
}

function parseFlag(raw: string | null): boolean {
  return raw === '1';
}

/** 测试注入用：纯内存 Map 存储 */
export function createMemoryStorage(initial?: Record<string, string>): AssistantStorage {
  const map = new Map<string, string>(initial ? Object.entries(initial) : []);
  return {
    getItem(key) {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

/**
 * 默认存储：优先 localStorage，访问或写入失败时静默降级到内存 Map。
 * 不在模块加载期触碰 localStorage，node 与隐私模式都可安全构造。
 */
export function createBrowserStorage(): AssistantStorage {
  const memory = new Map<string, string>();
  let local: Storage | null = null;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      local = globalThis.localStorage;
    }
  } catch {
    local = null;
  }

  return {
    getItem(key) {
      try {
        if (local) {
          const value = local.getItem(key);
          if (value !== null) return value;
        }
      } catch {
        // 安全上下文受限：降级读内存
      }
      return memory.has(key) ? (memory.get(key) as string) : null;
    },
    setItem(key, value) {
      try {
        if (local) {
          local.setItem(key, value);
          return;
        }
      } catch {
        // 配额/隐私模式写入失败：降级写内存，保证当次会话功能可用
      }
      memory.set(key, value);
    },
    removeItem(key) {
      try {
        local?.removeItem(key);
      } catch {
        // 忽略存储异常，继续清理内存副本
      }
      memory.delete(key);
    },
  };
}

export function readPrefs(storage: AssistantStorage): AssistantPrefs {
  try {
    return {
      hintDismissed: parseFlag(storage.getItem(ASSISTANT_STORAGE_KEYS.hintDismissed)),
      firstOpenDone: parseFlag(storage.getItem(ASSISTANT_STORAGE_KEYS.firstOpenDone)),
    };
  } catch {
    return { hintDismissed: false, firstOpenDone: false };
  }
}

/** 提示气泡是否应展示：任一偏好已写入即不再出现 */
export function shouldShowHint(prefs: AssistantPrefs): boolean {
  return !prefs.hintDismissed && !prefs.firstOpenDone;
}

export function markHintDismissed(storage: AssistantStorage): void {
  try {
    storage.setItem(ASSISTANT_STORAGE_KEYS.hintDismissed, '1');
  } catch {
    // 存储不可用时静默降级，提示逻辑仍可在内存态继续
  }
}

export function markFirstOpenDone(storage: AssistantStorage): void {
  try {
    storage.setItem(ASSISTANT_STORAGE_KEYS.firstOpenDone, '1');
  } catch {
    // 同上
  }
}

/* ------------------------------ 默认单例：供 React 组件直接使用 ------------------------------ */

const defaultStorage = createBrowserStorage();

export function readAssistantPrefs(): AssistantPrefs {
  return readPrefs(defaultStorage);
}

export function dismissAssistantHint(): void {
  markHintDismissed(defaultStorage);
}

export function markAssistantFirstOpenDone(): void {
  markFirstOpenDone(defaultStorage);
}
