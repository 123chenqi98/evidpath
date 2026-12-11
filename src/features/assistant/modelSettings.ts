// S42 助手模型设置存储：只写 sessionStorage，关标签即失效。
// 纪律：
// 1. 永不触碰 localStorage：Key 不允许跨标签/跨会话留存；本模块不 import 任何其它存储模块。
// 2. 所有存储访问全程 try/catch：隐私模式、配额失败、非浏览器环境一律静默降级内存 Map，绝不抛错。
// 3. 读写都以 assistantModel 的归一化函数收口，存储里只会是 {baseUrl, apiKey, model} 三个字符串。
import {
  createEmptyModelSettings,
  normalizeModelSettings,
} from './assistantModel';
import type { AssistantModelSettings } from './assistantModel';

export const ASSISTANT_MODEL_STORAGE_KEY = 'evidpath:assistant:model:v1';

export interface AssistantModelStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 测试注入用：纯内存 Map 存储 */
export function createMemoryModelStorage(initial?: Record<string, string>): AssistantModelStorage {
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
 * 默认存储：sessionStorage 优先，访问/写入失败降级内存 Map。
 * sessionStorage 懒读取：模块加载期与 node 环境都不触碰浏览器存储。
 */
export function createSessionModelStorage(): AssistantModelStorage {
  const memory = new Map<string, string>();

  function session(): Storage | null {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.sessionStorage) {
        return globalThis.sessionStorage;
      }
    } catch {
      // 安全上下文受限时视为不可用
    }
    return null;
  }

  return {
    getItem(key) {
      const store = session();
      if (store) {
        try {
          const value = store.getItem(key);
          memory.delete(key);
          return value;
        } catch {
          // 读失败降级内存副本
        }
      }
      return memory.has(key) ? (memory.get(key) as string) : null;
    },
    setItem(key, value) {
      memory.set(key, value);
      const store = session();
      if (!store) return;
      try {
        store.setItem(key, value);
      } catch {
        // 配额/隐私模式写入失败：保留内存副本，当次会话仍可用
      }
    },
    removeItem(key) {
      memory.delete(key);
      const store = session();
      if (!store) return;
      try {
        store.removeItem(key);
      } catch {
        // 清理失败忽略，内存副本已删
      }
    },
  };
}

/** 读取设置：缺失/JSON 损坏/形状不符一律回空设置，不抛错 */
export function readModelSettings(storage: AssistantModelStorage): AssistantModelSettings {
  try {
    const raw = storage.getItem(ASSISTANT_MODEL_STORAGE_KEY);
    if (!raw) return createEmptyModelSettings();
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyModelSettings();
    }
    return normalizeModelSettings(parsed as Partial<AssistantModelSettings>);
  } catch {
    return createEmptyModelSettings();
  }
}

/** 写入设置：先归一化再序列化，返回实际落库的值供调用方同步内存态 */
export function saveModelSettings(
  storage: AssistantModelStorage,
  settings: Partial<AssistantModelSettings>,
): AssistantModelSettings {
  const normalized = normalizeModelSettings(settings);
  try {
    storage.setItem(ASSISTANT_MODEL_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // createSessionModelStorage 内部已降级内存；注入存储抛错时同样静默，不打断保存流程
  }
  return normalized;
}

export function clearModelSettings(storage: AssistantModelStorage): void {
  try {
    storage.removeItem(ASSISTANT_MODEL_STORAGE_KEY);
  } catch {
    // 同上
  }
}

/* ------------------------------ 默认单例：供 React 组件直接使用 ------------------------------ */

const defaultStorage = createSessionModelStorage();

export function readStoredModelSettings(): AssistantModelSettings {
  return readModelSettings(defaultStorage);
}

export function persistModelSettings(
  settings: Partial<AssistantModelSettings>,
): AssistantModelSettings {
  return saveModelSettings(defaultStorage, settings);
}

export function clearStoredModelSettings(): void {
  clearModelSettings(defaultStorage);
}
