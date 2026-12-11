// S42 助手模型设置存储测试：node 环境。
// 关键安全断言：只写 sessionStorage，永不触碰 localStorage；会话存储异常时降级内存且不抛错。
import { afterEach, describe, expect, it } from 'vitest';
import {
  ASSISTANT_MODEL_STORAGE_KEY,
  clearModelSettings,
  createMemoryModelStorage,
  createSessionModelStorage,
  readModelSettings,
  saveModelSettings,
} from '../modelSettings';

const VALID = { baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-session-key', model: 'deepseek-chat' };

const installedKeys = [];

function trackGlobal(name) {
  installedKeys.push({ name, descriptor: Object.getOwnPropertyDescriptor(globalThis, name) });
}

function installGlobal(name, value) {
  trackGlobal(name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function restoreGlobals() {
  while (installedKeys.length > 0) {
    const { name, descriptor } = installedKeys.pop();
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

function fakeStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

afterEach(() => {
  restoreGlobals();
});

describe('readModelSettings / saveModelSettings · 纯存储读写', () => {
  it('写入后读回同值，存储 key 固定为 evidpath:assistant:model:v1', () => {
    const storage = createMemoryModelStorage();
    const saved = saveModelSettings(storage, VALID);
    expect(saved).toEqual(VALID);
    expect(storage.getItem(ASSISTANT_MODEL_STORAGE_KEY)).toBe(JSON.stringify(VALID));
    expect(readModelSettings(storage)).toEqual(VALID);
  });

  it('写入前归一化：去空白与 Base URL 尾部斜杠', () => {
    const storage = createMemoryModelStorage();
    saveModelSettings(storage, {
      baseUrl: '  https://api.deepseek.com/v1/  ',
      apiKey: '  sk-session-key  ',
      model: ' deepseek-chat ',
    });
    expect(readModelSettings(storage)).toEqual(VALID);
  });

  it('空存储返回空设置', () => {
    expect(readModelSettings(createMemoryModelStorage())).toEqual({
      baseUrl: '',
      apiKey: '',
      model: '',
    });
  });

  it('JSON 损坏或非对象时回落空设置，不抛错', () => {
    const broken = createMemoryModelStorage({ [ASSISTANT_MODEL_STORAGE_KEY]: '{not-json' });
    const nonObject = createMemoryModelStorage({ [ASSISTANT_MODEL_STORAGE_KEY]: '"plain-string"' });
    expect(readModelSettings(broken)).toEqual({ baseUrl: '', apiKey: '', model: '' });
    expect(readModelSettings(nonObject)).toEqual({ baseUrl: '', apiKey: '', model: '' });
  });

  it('清除后读回空设置', () => {
    const storage = createMemoryModelStorage();
    saveModelSettings(storage, VALID);
    clearModelSettings(storage);
    expect(readModelSettings(storage)).toEqual({ baseUrl: '', apiKey: '', model: '' });
  });
});

describe('createSessionModelStorage · 只写 sessionStorage', () => {
  it('读写走 sessionStorage，且全程不访问 localStorage', () => {
    const session = fakeStorage();
    let localAccess = 0;
    installGlobal('sessionStorage', session);
    trackGlobal('localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        localAccess += 1;
        throw new Error('Key 不允许写入 localStorage');
      },
    });

    const storage = createSessionModelStorage();
    saveModelSettings(storage, VALID);

    expect(session.map.get(ASSISTANT_MODEL_STORAGE_KEY)).toBe(JSON.stringify(VALID));
    expect(readModelSettings(storage)).toEqual(VALID);
    expect(localAccess).toBe(0);

    clearModelSettings(storage);
    expect(session.map.has(ASSISTANT_MODEL_STORAGE_KEY)).toBe(false);
  });

  it('sessionStorage 写入抛错时降级内存副本，当次会话仍可读回', () => {
    installGlobal('sessionStorage', {
      getItem() {
        throw new Error('同样被禁用');
      },
      setItem() {
        throw new Error('配额不足');
      },
      removeItem() {
        throw new Error('被禁用');
      },
    });

    const storage = createSessionModelStorage();
    expect(() => saveModelSettings(storage, VALID)).not.toThrow();
    expect(readModelSettings(storage)).toEqual(VALID);
    expect(() => clearModelSettings(storage)).not.toThrow();
    expect(readModelSettings(storage)).toEqual({ baseUrl: '', apiKey: '', model: '' });
  });

  it('非浏览器环境（无 sessionStorage）不抛错，走内存副本', () => {
    const storage = createSessionModelStorage();
    expect(() => saveModelSettings(storage, VALID)).not.toThrow();
    expect(readModelSettings(storage)).toEqual(VALID);
  });
});
