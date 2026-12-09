// 新手引导 store：S22 起由交互式产品漫游（ProductTour）接替原就地锚点气泡 + 使命清单卡。
// 纪律：
// 1. 持久化只用 localStorage，key 统一 evidpath:onboarding:v1:* 前缀（seen、steps 两个）；
//    所有存储访问全程 try/catch，隐私模式/配额失败降级内存态，绝不抛错。S22 不新增任何 key，
//    tourStepIndex/active 仅内存态，刷新按 seen 重新推导。
// 2. 与 guestMode.ts 机制相互独立：游客标记是会话内存态且禁用 localStorage，本模块是独立持久化模块，禁止合并。
// 3. 核心逻辑全部写成不依赖 DOM 的纯函数，存储以接口注入，node 环境可直接单测。
// 4. state.completed/seen、markStep/deriveProgress/nextPendingStep 链路原样保留，供 workbench 与 5 处埋点继续消费。
import { useSyncExternalStore } from 'react';
import { clampTourStep } from './tourModel';

export type OnboardingStepKey = 's1_resume' | 's2_evidence' | 's3_cluster' | 's4_track';

export const ONBOARDING_STEP_KEYS: OnboardingStepKey[] = [
  's1_resume',
  's2_evidence',
  's3_cluster',
  's4_track',
];

export const ONBOARDING_STORAGE_KEYS = {
  seen: 'evidpath:onboarding:v1:seen',
  steps: 'evidpath:onboarding:v1:steps',
} as const;

export interface OnboardingState {
  seen: boolean;
  completed: Record<OnboardingStepKey, boolean>;
}

export interface OnboardingProgress {
  done: number;
  total: number;
  allDone: boolean;
}

export interface OnboardingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 运行时快照：state 走持久化，active/tourStepIndex 仅内存态，刷新按 seen 重新推导 */
export interface OnboardingSnapshot {
  state: OnboardingState;
  /** 产品漫游是否进行中（ESC/跳过/完成可关闭本次，重放可再次开启） */
  active: boolean;
  /** 漫游当前步骤索引，纯内存态，不写存储；初始 0 */
  tourStepIndex: number;
}

export interface OnboardingStepCopy {
  mission: string;
  action: string;
  outcome: string;
}

/** Context-Action-Outcome 文案：告诉用户做什么、为什么 */
export const ONBOARDING_STEP_COPY: Record<OnboardingStepKey, OnboardingStepCopy> = {
  s1_resume: {
    mission: '解析一次简历',
    action: '在「准备 · 简历解析」点击「使用样例李明档案」，或上传一份文本型 PDF。',
    outcome: '产出结构化档案，后续所有评分与证据都以这份档案为事实基线。',
  },
  s2_evidence: {
    mission: '查看一个岗位的评分证据',
    action: '在「发现 · 岗位池」打开任意岗位抽屉，点击「生成匹配分析」。',
    outcome: '五维证据卡给出 JD 与简历的双向原文引用，每个扣分都可逐条溯源。',
  },
  s3_cluster: {
    mission: '跑通一次决策集群',
    action: '在「决策 · 决策集群」选择岗位并运行任一阶段，等待结果回到待批准门禁。',
    outcome: '五个角色按门禁顺序产出证据，逐段签批后汇总为岗位备战包。',
  },
  s4_track: {
    mission: '跟踪一条投递',
    action: '在岗位抽屉或岗位备战包中点击「加入投递看板」，真实新建一条投递记录。',
    outcome: '七态状态机接管后续流转，投递追踪页的待办、漏斗与时间线会同步更新。',
  },
};

/* ------------------------------ 纯函数（无 DOM） ------------------------------ */

export function createInitialCompleted(): Record<OnboardingStepKey, boolean> {
  return {
    s1_resume: false,
    s2_evidence: false,
    s3_cluster: false,
    s4_track: false,
  };
}

export function createInitialState(): OnboardingState {
  return { seen: false, completed: createInitialCompleted() };
}

/** 幂等打勾：已完成时返回原引用，避免 useSyncExternalStore 无效重渲染 */
export function markStep(state: OnboardingState, stepKey: OnboardingStepKey): OnboardingState {
  if (state.completed[stepKey]) return state;
  return { ...state, completed: { ...state.completed, [stepKey]: true } };
}

export function deriveProgress(state: OnboardingState): OnboardingProgress {
  const done = ONBOARDING_STEP_KEYS.filter((key) => state.completed[key]).length;
  const total = ONBOARDING_STEP_KEYS.length;
  return { done, total, allDone: done === total };
}

export function nextPendingStep(state: OnboardingState): OnboardingStepKey | null {
  return ONBOARDING_STEP_KEYS.find((key) => !state.completed[key]) ?? null;
}

/** 坏 JSON / 结构异常 / 未知字段一律回退初始态，绝不抛出 */
export function parseSteps(raw: string | null): Record<OnboardingStepKey, boolean> {
  if (typeof raw !== 'string' || raw.length === 0) return createInitialCompleted();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createInitialCompleted();
    }
    const record = parsed as Record<string, unknown>;
    const completed = createInitialCompleted();
    for (const key of ONBOARDING_STEP_KEYS) {
      if (record[key] === true) completed[key] = true;
    }
    return completed;
  } catch {
    return createInitialCompleted();
  }
}

export function serializeSteps(completed: Record<OnboardingStepKey, boolean>): string {
  return JSON.stringify(completed);
}

export function parseSeen(raw: string | null): boolean {
  return raw === '1';
}

/* ------------------------------ 存储实现 ------------------------------ */

/** 测试注入用：纯内存 Map 存储 */
export function createMemoryStorage(initial?: Record<string, string>): OnboardingStorage {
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
 * 不在模块加载期触碰 localStorage，实例化时也包 try/catch，node 与隐私模式都可安全构造。
 */
export function createBrowserStorage(): OnboardingStorage {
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

/* ------------------------------ store 工厂与订阅 ------------------------------ */

export interface OnboardingStore {
  getSnapshot(): OnboardingSnapshot;
  subscribe(listener: () => void): () => void;
  markStep(stepKey: OnboardingStepKey): void;
  /** 重放/首次进入：开启漫游并回到首步，不清 completed、不写存储 */
  startTour(): void;
  /** 跳过/完成/ESC 同源：关闭漫游并持久化 seen，之后不再自动弹出 */
  dismissTour(): void;
  /** 纯内存推进漫游步骤，经 clampTourStep 钳制，不写存储 */
  setTourStep(index: number): void;
  resetProgress(): void;
}

function safeGet(storage: OnboardingStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function createOnboardingStore(storage: OnboardingStorage): OnboardingStore {
  const state: OnboardingState = {
    seen: parseSeen(safeGet(storage, ONBOARDING_STORAGE_KEYS.seen)),
    completed: parseSteps(safeGet(storage, ONBOARDING_STORAGE_KEYS.steps)),
  };

  let snapshot: OnboardingSnapshot = {
    state,
    // 首次访问（无 seen）自动启动产品漫游；老用户不再自动弹出
    active: !state.seen,
    tourStepIndex: 0,
  };

  const listeners = new Set<() => void>();

  function emitChange() {
    listeners.forEach((listener) => listener());
  }

  function persist(nextState: OnboardingState) {
    try {
      storage.setItem(ONBOARDING_STORAGE_KEYS.steps, serializeSteps(nextState.completed));
      if (nextState.seen) {
        storage.setItem(ONBOARDING_STORAGE_KEYS.seen, '1');
      }
    } catch {
      // 存储完全不可用时内存态仍驱动当前会话，不抛错
    }
  }

  function update(next: OnboardingSnapshot) {
    snapshot = next;
    emitChange();
  }

  return {
    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    markStep(stepKey) {
      const nextState = markStep(snapshot.state, stepKey);
      if (nextState === snapshot.state) return;
      const withSeen = deriveProgress(nextState).allDone
        ? { ...nextState, seen: true }
        : nextState;
      persist(withSeen);
      update({ ...snapshot, state: withSeen });
    },

    startTour() {
      // 已在漫游中则不重复重置；重放入口只会在 active=false 时触发
      if (snapshot.active) return;
      update({ ...snapshot, active: true, tourStepIndex: 0 });
    },

    dismissTour() {
      // 跳过与完成同源：都写 seen，刷新后不再自动弹出
      const nextState = snapshot.state.seen
        ? snapshot.state
        : { ...snapshot.state, seen: true };
      try {
        storage.setItem(ONBOARDING_STORAGE_KEYS.seen, '1');
      } catch {
        // 存储不可用时降级：内存态仍关闭，当次会话不再弹出
      }
      if (snapshot.active === false && nextState === snapshot.state) return;
      update({ ...snapshot, state: nextState, active: false });
    },

    setTourStep(index) {
      const nextIndex = clampTourStep(index);
      if (nextIndex === snapshot.tourStepIndex) return;
      update({ ...snapshot, tourStepIndex: nextIndex });
    },

    resetProgress() {
      try {
        storage.removeItem(ONBOARDING_STORAGE_KEYS.steps);
        storage.removeItem(ONBOARDING_STORAGE_KEYS.seen);
      } catch {
        // 存储异常不阻塞内存重置
      }
      update({ state: createInitialState(), active: true, tourStepIndex: 0 });
    },
  };
}

/* ------------------------------ 默认单例与 React 绑定 ------------------------------ */

const defaultStore = createOnboardingStore(createBrowserStorage());

export function useOnboardingSnapshot(): OnboardingSnapshot {
  return useSyncExternalStore(defaultStore.subscribe, defaultStore.getSnapshot);
}

export function markOnboardingStep(stepKey: OnboardingStepKey): void {
  defaultStore.markStep(stepKey);
}

export function startTour(): void {
  defaultStore.startTour();
}

export function dismissTour(): void {
  defaultStore.dismissTour();
}

export function setTourStep(index: number): void {
  defaultStore.setTourStep(index);
}

export function resetOnboardingProgress(): void {
  defaultStore.resetProgress();
}
