// S54 档案按账号隔离：同一 storage 上游客 key 与 user key 互不影响，清空只影响当前 key。
import { describe, expect, it } from 'vitest';
import {
  PROFILE_STORAGE_KEY,
  createProfileStore,
  profileStorageKeyForScope,
} from '../profileStore';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

const guestCandidate = {
  id: 'DEMO-1',
  name: '游客档案',
  targetDirections: [],
  preferredCities: [],
  education: '本科',
  cohort: '',
  skills: [],
  experiences: [],
  source: { isFictional: false, label: '本机' },
};

const accountCandidate = { ...guestCandidate, id: 'U-1', name: '账号档案' };

describe('profileStorageKeyForScope', () => {
  it('游客使用固定 key，账号使用带 userId 的隔离 key', () => {
    expect(profileStorageKeyForScope(null)).toBe(PROFILE_STORAGE_KEY);
    expect(profileStorageKeyForScope('U-abc')).toBe('evidpath:profile:v1:user:U-abc');
    expect(profileStorageKeyForScope('U-a/b')).toContain('U-a%2Fb');
  });
});

describe('createProfileStore 账号切换', () => {
  it('切换 key 后读写互不串号，clearProfile 只清当前 key', () => {
    const storage = memoryStorage();
    let scope = null;
    const store = createProfileStore({
      storage,
      clock: () => '2026-12-14T00:00:00.000Z',
      storageKey: () => profileStorageKeyForScope(scope),
    });

    store.saveProfile(guestCandidate);
    expect(store.getProfile().name).toBe('游客档案');

    scope = 'U-1';
    store.useStorageKey(profileStorageKeyForScope(scope));
    expect(store.getStorageKey()).toBe('evidpath:profile:v1:user:U-1');
    expect(store.getProfile()).toBeNull();

    store.saveProfile(accountCandidate);
    expect(store.getProfile().name).toBe('账号档案');

    scope = null;
    store.useStorageKey(profileStorageKeyForScope(scope));
    expect(store.getProfile().name).toBe('游客档案');

    store.clearProfile();
    expect(store.getProfile()).toBeNull();
    scope = 'U-1';
    store.useStorageKey(profileStorageKeyForScope(scope));
    expect(store.getProfile().name).toBe('账号档案');
  });
});
