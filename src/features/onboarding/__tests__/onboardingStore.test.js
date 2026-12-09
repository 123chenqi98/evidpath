// S10 新手引导 store 纯逻辑测试：node 环境，不依赖 DOM；存储全部依赖注入。
import { describe, expect, it } from 'vitest';
import {
  ONBOARDING_STEP_KEYS,
  ONBOARDING_STORAGE_KEYS,
  createBrowserStorage,
  createMemoryStorage,
  createOnboardingStore,
  deriveProgress,
  markStep,
  createInitialState,
  parseSteps,
} from '../onboardingStore';

const KEY_PREFIX = 'evidpath:onboarding:v1:';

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

describe('onboardingStore 初始空状态', () => {
  it('无存储时四步均未完成、seen=false，且首次访问自动启动引导', () => {
    const store = createOnboardingStore(createMemoryStorage());
    const snapshot = store.getSnapshot();

    expect(snapshot.state.seen).toBe(false);
    for (const stepKey of ONBOARDING_STEP_KEYS) {
      expect(snapshot.state.completed[stepKey]).toBe(false);
    }
    expect(deriveProgress(snapshot.state)).toEqual({ done: 0, total: 4, allDone: false });
    expect(snapshot.active).toBe(true);
    expect(snapshot.tourStepIndex).toBe(0);
  });
});

describe('markStep 幂等', () => {
  it('重复埋点同一 step 不产生重复计数，且已完成时返回同一引用', () => {
    const initial = createInitialState();
    const once = markStep(initial, 's1_resume');
    const twice = markStep(once, 's1_resume');

    expect(twice).toBe(once);
    expect(deriveProgress(twice)).toEqual({ done: 1, total: 4, allDone: false });

    const store = createOnboardingStore(createMemoryStorage());
    store.markStep('s2_evidence');
    const snapshotAfterFirst = store.getSnapshot();
    store.markStep('s2_evidence');
    expect(store.getSnapshot()).toBe(snapshotAfterFirst);
    expect(deriveProgress(store.getSnapshot().state).done).toBe(1);
  });
});

describe('四步全部完成', () => {
  it('deriveProgress 返回 {done:4,total:4,allDone:true} 并写入 seen', () => {
    const storage = createMemoryStorage();
    const store = createOnboardingStore(storage);

    for (const stepKey of ONBOARDING_STEP_KEYS) {
      store.markStep(stepKey);
    }

    const { state } = store.getSnapshot();
    expect(deriveProgress(state)).toEqual({ done: 4, total: 4, allDone: true });
    expect(state.seen).toBe(true);
    expect(storage.getItem(ONBOARDING_STORAGE_KEYS.seen)).toBe('1');

    const persistedSteps = JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEYS.steps));
    expect(persistedSteps).toEqual({
      s1_resume: true,
      s2_evidence: true,
      s3_cluster: true,
      s4_track: true,
    });
  });

  it('全流程只出现 evidpath:onboarding:v1:* 前缀的两个 key', () => {
    // 探针存储：记录所有被触碰的 key，审计命名空间是否散落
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

    const store = createOnboardingStore(probeStorage);
    for (const stepKey of ONBOARDING_STEP_KEYS) {
      store.markStep(stepKey);
    }
    store.resetProgress();

    expect(ONBOARDING_STORAGE_KEYS.seen).toBe(`${KEY_PREFIX}seen`);
    expect(ONBOARDING_STORAGE_KEYS.steps).toBe(`${KEY_PREFIX}steps`);
    expect([...touchedKeys].every((key) => key.startsWith(KEY_PREFIX))).toBe(true);
    expect([...touchedKeys].sort()).toEqual(
      [ONBOARDING_STORAGE_KEYS.seen, ONBOARDING_STORAGE_KEYS.steps].sort(),
    );
  });
});

describe('seen 持久化与重置', () => {
  it('新 store 从同一存储读取 seen/进度；reset 后回到初始态并清空 key', () => {
    const storage = createMemoryStorage();
    const first = createOnboardingStore(storage);
    first.markStep('s1_resume');
    first.markStep('s2_evidence');
    first.markStep('s3_cluster');
    first.markStep('s4_track');

    const rehydrated = createOnboardingStore(storage);
    const snapshot = rehydrated.getSnapshot();
    expect(snapshot.state.seen).toBe(true);
    expect(deriveProgress(snapshot.state).done).toBe(4);
    // 老用户不再自动弹出漫游，内存态步骤索引回到初始 0
    expect(snapshot.active).toBe(false);
    expect(snapshot.tourStepIndex).toBe(0);

    rehydrated.resetProgress();
    const reset = rehydrated.getSnapshot();
    expect(reset.state).toEqual(createInitialState());
    expect(reset.active).toBe(true);
    expect(reset.tourStepIndex).toBe(0);
    expect(storage.getItem(ONBOARDING_STORAGE_KEYS.seen)).toBeNull();
    expect(storage.getItem(ONBOARDING_STORAGE_KEYS.steps)).toBeNull();
  });

  it('dismissTour 关闭漫游并写 seen，重开 store 不再自动弹出；startTour 不清 completed 且回到首步', () => {
    const storage = createMemoryStorage();
    const store = createOnboardingStore(storage);
    store.markStep('s1_resume');
    store.setTourStep(3);

    store.dismissTour();
    const dismissed = store.getSnapshot();
    expect(dismissed.active).toBe(false);
    expect(dismissed.state.seen).toBe(true);
    // 跳过/完成同源：seen 持久化后刷新不再自动弹
    expect(storage.getItem(ONBOARDING_STORAGE_KEYS.seen)).toBe('1');
    const rehydrated = createOnboardingStore(storage);
    expect(rehydrated.getSnapshot().active).toBe(false);

    store.startTour();
    const replayed = store.getSnapshot();
    expect(replayed.active).toBe(true);
    expect(replayed.tourStepIndex).toBe(0);
    // 重放只重开漫游，不清空已完成的使命进度、不删 steps 存储
    expect(replayed.state.completed.s1_resume).toBe(true);
    expect(storage.getItem(ONBOARDING_STORAGE_KEYS.steps)).not.toBeNull();
  });

  it('setTourStep 经钳制后更新内存索引，重复写入同值返回同一快照引用', () => {
    const store = createOnboardingStore(createMemoryStorage());
    store.setTourStep(2);
    expect(store.getSnapshot().tourStepIndex).toBe(2);

    const before = store.getSnapshot();
    store.setTourStep(2);
    expect(store.getSnapshot()).toBe(before);

    store.setTourStep(99);
    expect(store.getSnapshot().tourStepIndex).toBe(5);
    store.setTourStep(-1);
    expect(store.getSnapshot().tourStepIndex).toBe(0);
  });

  it('setTourStep 纯内存推进，不写任何 localStorage key', () => {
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

    const store = createOnboardingStore(probeStorage);
    touchedKeys.clear();
    store.setTourStep(1);
    store.setTourStep(4);
    store.setTourStep(99);

    expect(store.getSnapshot().tourStepIndex).toBe(5);
    expect([...touchedKeys]).toEqual([]);
    expect(map.size).toBe(0);
  });
});

describe('存储异常降级', () => {
  it('注入全程抛错的 storage 时，store 不抛错且内存态仍可推进', () => {
    expect(() => {
      const store = createOnboardingStore(createThrowingStorage());
      store.markStep('s1_resume');
      store.markStep('s1_resume');
      expect(deriveProgress(store.getSnapshot().state).done).toBe(1);
      store.resetProgress();
      expect(deriveProgress(store.getSnapshot().state).done).toBe(0);
    }).not.toThrow();
  });

  it('globalThis.localStorage 访问即抛错时，browserStorage 降级内存且不抛错', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError');
      },
    });

    try {
      let storage;
      expect(() => {
        storage = createBrowserStorage();
      }).not.toThrow();

      expect(() => storage.setItem(ONBOARDING_STORAGE_KEYS.seen, '1')).not.toThrow();
      expect(storage.getItem(ONBOARDING_STORAGE_KEYS.seen)).toBe('1');
      expect(() => storage.removeItem(ONBOARDING_STORAGE_KEYS.seen)).not.toThrow();
      expect(storage.getItem(ONBOARDING_STORAGE_KEYS.seen)).toBeNull();
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'localStorage', descriptor);
      } else {
        delete globalThis.localStorage;
      }
    }
  });
});

describe('版本前缀隔离与脏数据', () => {
  it('坏 JSON / 非法结构回退初始态，不解析崩溃', () => {
    expect(parseSteps(null)).toEqual(createInitialState().completed);
    expect(parseSteps('')).toEqual(createInitialState().completed);
    expect(parseSteps('{not-json')).toEqual(createInitialState().completed);
    expect(parseSteps('["s1_resume"]')).toEqual(createInitialState().completed);
    expect(parseSteps('null')).toEqual(createInitialState().completed);
  });

  it('只采信已知 stepKey，未知字段与旧版本脏数据被忽略', () => {
    const parsed = parseSteps(
      JSON.stringify({ s1_resume: true, legacy_step: true, s2_evidence: 'yes' }),
    );
    expect(parsed.s1_resume).toBe(true);
    expect(parsed.s2_evidence).toBe(false);
    expect(parsed.s3_cluster).toBe(false);
    expect(parsed.s4_track).toBe(false);
  });

  it('旧版本 key 与脏 seen 不影响 hydration', () => {
    const storage = createMemoryStorage({
      'evidpath:onboarding:v0:steps': '{"s1_resume":true}',
      [ONBOARDING_STORAGE_KEYS.steps]: '{broken-json',
      [ONBOARDING_STORAGE_KEYS.seen]: 'maybe',
    });

    const store = createOnboardingStore(storage);
    const { state } = store.getSnapshot();
    expect(state.seen).toBe(false);
    expect(deriveProgress(state).done).toBe(0);
    expect(store.getSnapshot().active).toBe(true);
  });
});
