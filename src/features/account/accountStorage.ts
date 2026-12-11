// S43 账号与数据自主权：本机存储适配器，只认 evidpath: 命名空间。
// 纪律：
// 1. 不新增任何存储 key：本模块只对既有键做枚举 / 读取 / 写入 / 清除，业务键名一律来自其它模块导出。
// 2. 清除只删 evidpath: 前缀键，同一浏览器上其它站点或其它前缀的数据一个都不碰。
// 3. 条目读写复用 onboardingStore 的 createBrowserStorage（禁止复制第二套存储实现），
//    键枚举额外补一层 keys()；全程 try/catch，隐私模式与配额失败静默降级，绝不抛错。
import { createBrowserStorage } from '@/features/onboarding/onboardingStore';

/** 本产品全部持久化键的固定前缀；后续版本升级不改前缀，只在键内升版本号 */
export const EVIDPATH_STORAGE_PREFIX = 'evidpath:';

/** 一次键写入：value 为 null 表示删除该键（导入时用于忠实还原「本机没有这条数据」） */
export interface KeyWrite {
  key: string;
  value: string | null;
}

/**
 * S43 本机存储端口：在既有 getItem/setItem/removeItem 之上补 keys()，
 * 因此本接口结构上兼容 onboardingStore / assistantPrefs 的 Storage 端口，可直接传参复用它们的解析函数。
 */
export interface AccountStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** 枚举存储中全部键（含非 evidpath: 键，由调用方过滤） */
  keys(): string[];
}

/** 键是否属于本产品命名空间 */
export function isEvidpathKey(key: string): boolean {
  return typeof key === 'string' && key.startsWith(EVIDPATH_STORAGE_PREFIX);
}

/** 只保留 evidpath: 前缀键：去重 + 字典序排序，保证清单与导出结果可重放 */
export function listEvidpathKeys(storage: AccountStorage): string[] {
  const keys: string[] = [];
  try {
    for (const key of storage.keys()) {
      if (!isEvidpathKey(key) || keys.includes(key)) continue;
      keys.push(key);
    }
  } catch {
    return [];
  }
  return keys.sort();
}

/** 清除本机全部 evidpath: 键，返回被删除的键名（其它站点/前缀键零影响） */
export function clearEvidpathKeys(storage: AccountStorage): string[] {
  const removed = listEvidpathKeys(storage);
  for (const key of removed) {
    try {
      storage.removeItem(key);
    } catch {
      // 单键删除失败不阻塞其余清理，返回值仍以「已列出待删」为准
    }
  }
  return removed;
}

/** 按写入计划落盘：value 为 null 的键做删除，其余覆盖写入；单键失败不阻塞后续 */
export function applyKeyWrites(
  storage: AccountStorage,
  writes: readonly KeyWrite[],
): { written: number; removed: number } {
  let written = 0;
  let removed = 0;
  for (const write of writes) {
    if (!write || typeof write.key !== 'string' || !isEvidpathKey(write.key)) continue;
    try {
      if (write.value === null) {
        storage.removeItem(write.key);
        removed += 1;
      } else {
        storage.setItem(write.key, write.value);
        written += 1;
      }
    } catch {
      // 隐私模式/配额失败：跳过该键，继续处理剩余键
    }
  }
  return { written, removed };
}

/** 读取单个键，异常一律按「不存在」处理 */
export function readKey(storage: AccountStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/** 测试注入：纯内存 Map 存储，keys() 由 Map 键枚举 */
export function createMemoryAccountStorage(initial?: Record<string, string>): AccountStorage {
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
    keys() {
      return [...map.keys()];
    },
  };
}

/**
 * 默认浏览器存储：条目读写交给既有 createBrowserStorage（localStorage 优先 + 内存兜底），
 * keys() 只在调用时读 localStorage，访问受限或抛错时返回空数组。
 */
export function createBrowserAccountStorage(): AccountStorage {
  const items = createBrowserStorage();

  function keys(): string[] {
    try {
      const local = globalThis.localStorage;
      if (!local) return [];
      const list: string[] = [];
      for (let index = 0; index < local.length; index += 1) {
        const key = local.key(index);
        if (typeof key === 'string' && key.length > 0) list.push(key);
      }
      return list;
    } catch {
      return [];
    }
  }

  return {
    getItem: (key) => items.getItem(key),
    setItem: (key, value) => items.setItem(key, value),
    removeItem: (key) => items.removeItem(key),
    keys,
  };
}
