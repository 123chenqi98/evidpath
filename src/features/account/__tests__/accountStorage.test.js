// S43 本机存储适配器测试：node 环境，纯内存 Map 注入，不碰真实 localStorage。
// 口径：只认 evidpath: 前缀，清除时其它站点键一个都不许动。
import { describe, expect, it } from 'vitest';
import {
  EVIDPATH_STORAGE_PREFIX,
  applyKeyWrites,
  clearEvidpathKeys,
  createMemoryAccountStorage,
  isEvidpathKey,
  listEvidpathKeys,
  readKey,
} from '../accountStorage';

describe('evidpath 命名空间口径', () => {
  it('前缀常量固定为 evidpath:', () => {
    expect(EVIDPATH_STORAGE_PREFIX).toBe('evidpath:');
  });

  it('isEvidpathKey 只认本产品前缀，其它站点键一律 false', () => {
    expect(isEvidpathKey('evidpath:profile:v1:current')).toBe(true);
    expect(isEvidpathKey('evidpath:')).toBe(true);
    expect(isEvidpathKey('evidpath.jobPool.filter')).toBe(false);
    expect(isEvidpathKey('other-site:token')).toBe(false);
    expect(isEvidpathKey('')).toBe(false);
    expect(isEvidpathKey(null)).toBe(false);
  });
});

describe('listEvidpathKeys', () => {
  it('只列出 evidpath: 键，其它站点键完全不出现在结果里', () => {
    const storage = createMemoryAccountStorage({
      'evidpath:profile:v1:current': '{}',
      'evidpath:notifications:v1:read': '[]',
      'other-site:token': 'secret',
      'evidpath.jobPool.filter': '{}',
    });

    expect(listEvidpathKeys(storage)).toEqual([
      'evidpath:notifications:v1:read',
      'evidpath:profile:v1:current',
    ]);
  });

  it('重复键去重并按字典序排序，结果可重放', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      keys: () => ['evidpath:b', 'evidpath:a', 'evidpath:b', 'x:y'],
    };

    expect(listEvidpathKeys(storage)).toEqual(['evidpath:a', 'evidpath:b']);
  });

  it('keys() 抛错时返回空数组而不是把异常抛给调用方', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      keys: () => {
        throw new Error('storage blocked');
      },
    };

    expect(() => listEvidpathKeys(storage)).not.toThrow();
    expect(listEvidpathKeys(storage)).toEqual([]);
  });
});

describe('clearEvidpathKeys', () => {
  it('只删 evidpath: 键，其它站点数据原样保留', () => {
    const storage = createMemoryAccountStorage({
      'evidpath:profile:v1:current': '{"a":1}',
      'evidpath:onboarding:v1:seen': '1',
      'other-site:token': 'keep-me',
      'evidpath.jobPool.filter': '{"city":"杭州"}',
    });

    const removed = clearEvidpathKeys(storage);

    expect(removed).toEqual(['evidpath:onboarding:v1:seen', 'evidpath:profile:v1:current']);
    expect(storage.getItem('evidpath:profile:v1:current')).toBeNull();
    expect(storage.getItem('evidpath:onboarding:v1:seen')).toBeNull();
    expect(storage.getItem('other-site:token')).toBe('keep-me');
    expect(storage.getItem('evidpath.jobPool.filter')).toBe('{"city":"杭州"}');
  });

  it('二次清除返回空数组且幂等不抛错', () => {
    const storage = createMemoryAccountStorage({ 'evidpath:profile:v1:current': '{}' });

    expect(clearEvidpathKeys(storage)).toHaveLength(1);
    expect(clearEvidpathKeys(storage)).toEqual([]);
    expect(() => clearEvidpathKeys(storage)).not.toThrow();
  });

  it('单个键删除抛错不阻塞其余键清理', () => {
    const store = new Map([
      ['evidpath:a', '1'],
      ['evidpath:b', '2'],
    ]);
    const storage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => {
        if (key === 'evidpath:a') throw new Error('quota');
        store.delete(key);
      },
      keys: () => [...store.keys()],
    };

    const removed = clearEvidpathKeys(storage);

    expect(removed).toEqual(['evidpath:a', 'evidpath:b']);
    expect(store.has('evidpath:a')).toBe(true);
    expect(store.has('evidpath:b')).toBe(false);
  });
});

describe('applyKeyWrites', () => {
  it('字符串值写入、null 值删除，并返回写入/删除计数', () => {
    const storage = createMemoryAccountStorage({ 'evidpath:old': 'x' });

    const result = applyKeyWrites(storage, [
      { key: 'evidpath:notifications:v1:read', value: '["n1"]' },
      { key: 'evidpath:old', value: null },
    ]);

    expect(result).toEqual({ written: 1, removed: 1 });
    expect(storage.getItem('evidpath:notifications:v1:read')).toBe('["n1"]');
    expect(storage.getItem('evidpath:old')).toBeNull();
  });

  it('非 evidpath: 键一律不写不删，避免误伤其它站点数据', () => {
    const storage = createMemoryAccountStorage({ 'other-site:token': 'keep-me' });

    const result = applyKeyWrites(storage, [
      { key: 'other-site:token', value: null },
      { key: 'other-site:new', value: 'nope' },
      { key: '', value: 'nope' },
    ]);

    expect(result).toEqual({ written: 0, removed: 0 });
    expect(storage.getItem('other-site:token')).toBe('keep-me');
    expect(storage.getItem('other-site:new')).toBeNull();
  });

  it('单键写入抛错时跳过并继续处理后续键', () => {
    const store = new Map();
    const storage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => {
        if (key === 'evidpath:broken') throw new Error('quota');
        store.set(key, value);
      },
      removeItem: (key) => store.delete(key),
      keys: () => [...store.keys()],
    };

    const result = applyKeyWrites(storage, [
      { key: 'evidpath:broken', value: '1' },
      { key: 'evidpath:ok', value: '2' },
    ]);

    expect(result).toEqual({ written: 1, removed: 0 });
    expect(store.get('evidpath:ok')).toBe('2');
  });
});

describe('readKey', () => {
  it('缺失键返回 null，getItem 抛错也返回 null', () => {
    expect(readKey(createMemoryAccountStorage(), 'evidpath:none')).toBeNull();

    const throwing = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {},
      removeItem: () => {},
      keys: () => [],
    };
    expect(() => readKey(throwing, 'evidpath:profile:v1:current')).not.toThrow();
    expect(readKey(throwing, 'evidpath:profile:v1:current')).toBeNull();
  });
});
