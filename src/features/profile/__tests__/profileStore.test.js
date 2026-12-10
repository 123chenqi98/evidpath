// S28a 浏览器本地档案库纯逻辑测试：node 环境，不依赖 DOM；存储全部依赖注入。
// 写法对齐 onboardingStore.test.js：createMemoryStorage 注入、descriptor 替换模拟 localStorage 抛错。
import { describe, expect, it } from 'vitest';
import {
  createBrowserStorage,
  createMemoryStorage,
} from '@/features/onboarding/onboardingStore';
import {
  PROFILE_ENVELOPE_VERSION,
  PROFILE_STORAGE_KEY,
  createProfileStore,
  isCandidateShape,
  parseProfile,
  serializeProfile,
} from '../profileStore';

const FIXED_CLOCK = () => '2026-12-10T08:30:00.000Z';

function createCandidate(overrides = {}) {
  return {
    id: 'CAND-TEST',
    name: '李明',
    targetDirections: ['数据分析'],
    preferredCities: ['杭州'],
    education: '本科',
    cohort: '2027 届',
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '实习',
        name: '杭州云帆零售科技（虚构）',
        role: '数据分析实习生',
        period: '2026.06–2026.09',
        description: '负责连锁门店经营日报与经营看板搭建。',
        metrics: ['日报取数从 4 小时压缩至 20 分钟'],
      },
    ],
    source: { isFictional: true, label: '虚构候选人档案种子' },
    ...overrides,
  };
}

function createThrowingStorage() {
  return {
    getItem() {
      throw new Error('storage blocked');
    },
    setItem() {
      throw new Error('storage blocked');
    },
    removeItem() {
      throw new Error('storage blocked');
    },
  };
}

describe('profileStore 首轮空状态', () => {
  it('无本地档案时 getProfile 返回 null、hasLocalProfile 为 false', () => {
    const store = createProfileStore({ storage: createMemoryStorage(), clock: FIXED_CLOCK });

    expect(store.getProfile()).toBeNull();
    expect(store.hasLocalProfile()).toBe(false);
  });
});

describe('save/get 往返与存储信封', () => {
  it('save 后 get 往返一致，信封含 version=1 与 clock 提供的 savedAt', () => {
    const storage = createMemoryStorage();
    const store = createProfileStore({ storage, clock: FIXED_CLOCK });
    const candidate = createCandidate();

    store.saveProfile(candidate);

    expect(store.getProfile()).toEqual(candidate);
    expect(store.hasLocalProfile()).toBe(true);

    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const envelope = JSON.parse(raw);
    expect(envelope.version).toBe(PROFILE_ENVELOPE_VERSION);
    expect(envelope.savedAt).toBe('2026-12-10T08:30:00.000Z');
    expect(envelope.candidate).toEqual(candidate);
  });

  it('新 store 实例从同一存储水合：模拟刷新页面后档案仍在', () => {
    const storage = createMemoryStorage();
    const candidate = createCandidate({ name: '王芳' });
    createProfileStore({ storage, clock: FIXED_CLOCK }).saveProfile(candidate);

    const rehydrated = createProfileStore({ storage, clock: FIXED_CLOCK });
    expect(rehydrated.hasLocalProfile()).toBe(true);
    expect(rehydrated.getProfile()).toEqual(candidate);
  });

  it('全流程只触碰 PROFILE_STORAGE_KEY 一个 key，无散落硬编码', () => {
    const touchedKeys = new Set();
    const map = new Map();
    const probeStorage = {
      getItem(key) {
        touchedKeys.add(key);
        return map.has(key) ? map.get(key) : null;
      },
      setItem(key, value) {
        touchedKeys.add(key);
        map.set(key, value);
      },
      removeItem(key) {
        touchedKeys.add(key);
        map.delete(key);
      },
    };
    const store = createProfileStore({ storage: probeStorage, clock: FIXED_CLOCK });

    store.hasLocalProfile();
    store.saveProfile(createCandidate());
    store.getProfile();
    store.clearProfile();

    expect([...touchedKeys]).toEqual([PROFILE_STORAGE_KEY]);
    expect(PROFILE_STORAGE_KEY).toBe('evidpath:profile:v1:current');
  });
});

describe('clearProfile', () => {
  it('clear 后 hasLocalProfile 为 false、getProfile 为 null 且存储 key 移除', () => {
    const storage = createMemoryStorage();
    const store = createProfileStore({ storage, clock: FIXED_CLOCK });
    store.saveProfile(createCandidate());
    expect(store.hasLocalProfile()).toBe(true);

    store.clearProfile();

    expect(store.hasLocalProfile()).toBe(false);
    expect(store.getProfile()).toBeNull();
    expect(storage.getItem(PROFILE_STORAGE_KEY)).toBeNull();
  });
});

describe('parseProfile 脏数据安全降级', () => {
  it('null/空串/坏 JSON/非对象信封一律返回 null 且不抛错', () => {
    expect(parseProfile(null)).toBeNull();
    expect(parseProfile('')).toBeNull();
    expect(parseProfile('{broken-json')).toBeNull();
    expect(parseProfile('null')).toBeNull();
    expect(parseProfile('[]')).toBeNull();
    expect(parseProfile('"plain-string"')).toBeNull();
  });

  it('version 不符 / savedAt 异常 / candidate 残缺一律返回 null', () => {
    const candidate = createCandidate();

    expect(
      parseProfile(JSON.stringify({ version: 2, savedAt: 'x', candidate })),
    ).toBeNull();
    expect(
      parseProfile(JSON.stringify({ version: 1, savedAt: '', candidate })),
    ).toBeNull();
    expect(
      parseProfile(JSON.stringify({ version: 1, savedAt: 'x', candidate: null })),
    ).toBeNull();
    expect(
      parseProfile(
        JSON.stringify({ version: 1, savedAt: 'x', candidate: { name: '残缺档案' } }),
      ),
    ).toBeNull();

    const brokenExperience = createCandidate();
    brokenExperience.experiences = [{ kind: '实习' }];
    expect(
      parseProfile(JSON.stringify({ version: 1, savedAt: 'x', candidate: brokenExperience })),
    ).toBeNull();
  });

  it('手动写入存储的脏字符串经 store 读取时安全降级为 null，不抛错', () => {
    const storage = createMemoryStorage({ [PROFILE_STORAGE_KEY]: '{dirty' });
    const store = createProfileStore({ storage, clock: FIXED_CLOCK });
    expect(() => {
      expect(store.getProfile()).toBeNull();
      expect(store.hasLocalProfile()).toBe(false);
    }).not.toThrow();
  });

  it('合法信封 serialize/parse 往返一致', () => {
    const candidate = createCandidate();
    const raw = serializeProfile({
      version: PROFILE_ENVELOPE_VERSION,
      savedAt: '2026-12-10T08:30:00.000Z',
      candidate,
    });
    expect(parseProfile(raw)).toEqual(candidate);
  });
});

describe('isCandidateShape 结构守卫', () => {
  it('source 对象字段缺失或类型不符判定为残缺', () => {
    expect(isCandidateShape(createCandidate())).toBe(true);
    expect(isCandidateShape(null)).toBe(false);
    expect(isCandidateShape([])).toBe(false);
    const noSource = createCandidate();
    delete noSource.source;
    expect(isCandidateShape(noSource)).toBe(false);
    const badSource = createCandidate({ source: { isFictional: true } });
    expect(isCandidateShape(badSource)).toBe(false);
    const badSkills = createCandidate({ skills: ['SQL', 42] });
    expect(isCandidateShape(badSkills)).toBe(false);
  });
});

describe('subscribe 订阅通知', () => {
  it('save/clear 触发监听，退订后不再触发', () => {
    const store = createProfileStore({ storage: createMemoryStorage(), clock: FIXED_CLOCK });
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });

    store.saveProfile(createCandidate());
    expect(calls).toBe(1);
    store.clearProfile();
    expect(calls).toBe(2);

    unsubscribe();
    store.saveProfile(createCandidate({ name: '陈琦' }));
    store.clearProfile();
    expect(calls).toBe(2);
  });

  it('多个监听各自独立退订', () => {
    const store = createProfileStore({ storage: createMemoryStorage(), clock: FIXED_CLOCK });
    let firstCalls = 0;
    let secondCalls = 0;
    const unsubscribeFirst = store.subscribe(() => {
      firstCalls += 1;
    });
    store.subscribe(() => {
      secondCalls += 1;
    });

    store.saveProfile(createCandidate());
    unsubscribeFirst();
    store.clearProfile();

    expect(firstCalls).toBe(1);
    expect(secondCalls).toBe(2);
  });
});

describe('clock 注入纪律', () => {
  it('savedAt 完全取自注入 clock 且每次 save 实时取值，模块自身不产生时间', () => {
    const storage = createMemoryStorage();
    const marks = ['2026-12-10T08:30:00.000Z', '2026-12-10T09:45:00.000Z'];
    let clockCalls = 0;
    const clock = () => marks[clockCalls++];
    const store = createProfileStore({ storage, clock });

    store.saveProfile(createCandidate());
    expect(clockCalls).toBe(1);
    expect(JSON.parse(storage.getItem(PROFILE_STORAGE_KEY)).savedAt).toBe(marks[0]);

    store.saveProfile(createCandidate({ name: '赵蕊' }));
    expect(clockCalls).toBe(2);
    expect(JSON.parse(storage.getItem(PROFILE_STORAGE_KEY)).savedAt).toBe(marks[1]);
  });
});

describe('存储异常降级', () => {
  it('注入全程抛错的 storage 时，store 方法不抛错且静默降级', () => {
    const store = createProfileStore({ storage: createThrowingStorage(), clock: FIXED_CLOCK });

    expect(() => {
      expect(store.hasLocalProfile()).toBe(false);
      store.saveProfile(createCandidate());
      expect(store.getProfile()).toBeNull();
      store.clearProfile();
      let calls = 0;
      const unsubscribe = store.subscribe(() => {
        calls += 1;
      });
      store.saveProfile(createCandidate());
      expect(calls).toBe(1);
      unsubscribe();
    }).not.toThrow();
  });

  it('globalThis.localStorage 访问即抛错时，browserStorage 降级内存且档案当次会话可用', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });

    try {
      let store;
      expect(() => {
        store = createProfileStore({ storage: createBrowserStorage(), clock: FIXED_CLOCK });
      }).not.toThrow();

      const candidate = createCandidate();
      expect(() => store.saveProfile(candidate)).not.toThrow();
      expect(store.hasLocalProfile()).toBe(true);
      expect(store.getProfile()).toEqual(candidate);
      expect(() => store.clearProfile()).not.toThrow();
      expect(store.hasLocalProfile()).toBe(false);
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete globalThis.localStorage;
      }
    }
  });
});
