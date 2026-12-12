// S43 账号与数据自主权：本机数据清单 / 导出载荷 / 恢复写入（纯逻辑，不 import React/DOM/Date）。
// 纪律：
// 1. 只读既有 localStorage 键（profile / notifications / onboarding / assistant），本模块不新增任何存储 key；
//    档案解析复用 profileStore.parseProfile，通知 / 引导 / 助手偏好复用各自模块的既有解析函数，禁止第二套解析。
// 2. 密钥类配置（助手模型会话 Key）与未识别键一律不导出内容，只统计键名，避免把敏感配置带进导出文件或迁移码。
// 3. 本模块不产生时间戳：exportedAt 由调用方注入；投递记录不是本机数据，由调用方经既有接口读取后传入。
import type { ApplicationView, Candidate } from '@/types';
import { PROFILE_STORAGE_KEY, parseProfile } from '@/features/profile/profileStore';
import {
  NOTIFICATION_STORAGE_KEYS,
  parseReadIds,
  parseStatuses,
  parseSubscriptions,
} from '@/features/notifications/notificationStore';
import {
  ONBOARDING_STEP_KEYS,
  ONBOARDING_STORAGE_KEYS,
  parseSeen,
  parseSteps,
  serializeSteps,
  type OnboardingStepKey,
} from '@/features/onboarding/onboardingStore';
import { ASSISTANT_STORAGE_KEYS, readPrefs } from '@/features/assistant/assistantPrefs';
import { ASSISTANT_MODEL_STORAGE_KEY } from '@/features/assistant/modelSettings';
import type { NotificationSubscription } from '@/features/notifications/notificationModel';
import {
  listEvidpathKeys,
  readKey,
  type AccountStorage,
  type KeyWrite,
} from './accountStorage';

/** 面板与导出文件统一口径的本地模式声明：没有账号体系，也没有云端 */
export const LOCAL_MODE_STATEMENT =
  '当前为本地模式，数据仅存本机，不上传服务器。本产品没有账号体系与云端同步，换电脑、换浏览器或清空浏览器缓存后本机数据不会自动恢复，请用导出文件或迁移码自行备份。';

/** localStorage 中需要导出内容的既有业务键（键名全部来自各自模块导出，不在此硬编码） */
export const LOCAL_DATA_KEYS = {
  profile: PROFILE_STORAGE_KEY,
  notificationsRead: NOTIFICATION_STORAGE_KEYS.read,
  notificationsSubscriptions: NOTIFICATION_STORAGE_KEYS.subscriptions,
  notificationsStatuses: NOTIFICATION_STORAGE_KEYS.statuses,
  onboardingSeen: ONBOARDING_STORAGE_KEYS.seen,
  onboardingSteps: ONBOARDING_STORAGE_KEYS.steps,
  assistantHintDismissed: ASSISTANT_STORAGE_KEYS.hintDismissed,
  assistantFirstOpenDone: ASSISTANT_STORAGE_KEYS.firstOpenDone,
} as const;

/** 明确不导出内容的本机键：助手模型设置含用户自填 Key，只允许活在当前标签页内存里 */
export const SENSITIVE_STORAGE_KEYS: string[] = [ASSISTANT_MODEL_STORAGE_KEY];

export interface LocalNotifications {
  readIds: string[];
  subscriptions: NotificationSubscription[];
  /** 上次同步的投递状态基线（appId → status） */
  statuses: Record<string, string>;
}

export interface LocalPreferences {
  onboardingSeen: boolean;
  onboardingSteps: Record<OnboardingStepKey, boolean>;
  hintDismissed: boolean;
  firstOpenDone: boolean;
}

export interface LocalDataSnapshot {
  profile: Candidate | null;
  notifications: LocalNotifications;
  preferences: LocalPreferences;
  /** 本机真实存在的 evidpath: 键（排序后） */
  presentKeys: string[];
  /** 命中敏感排除、内容不导出的键 */
  excludedKeys: string[];
  /** 未识别的 evidpath: 键：只统计键名，内容不导出 */
  unknownKeys: string[];
}

export interface ApplicationSummary {
  count: number;
  /** 演示服务是否成功读取到投递快照 */
  available: boolean;
}

export interface InventoryRow {
  key: 'profile' | 'applications' | 'preferences' | 'notifications';
  label: string;
  count: number;
  unit: string;
  /** 该行数据实际存在哪里：本机 localStorage / 本机演示服务内存 */
  scope: 'local' | 'server';
  detail: string;
}

/** 导出用的投递记录：只取 GET /api/applications 既有字段，不编造 */
export interface ExportApplication {
  id: string;
  jobId: string;
  status: string;
  note: string;
  appliedAt: string | null;
  updatedAt: string;
  jobTitle: string | null;
}

export interface ExportApplications {
  /** server_memory = 本机演示服务内存态快照；unavailable = 本次未读到，导出里明确标注而不是留空数据 */
  source: 'server_memory' | 'unavailable';
  count: number;
  items: ExportApplication[];
}

export interface LocalExportPayload {
  schema: 'evidpath.local-data-export';
  version: 1;
  mode: 'local-only';
  exportedAt: string;
  statement: string;
  local: {
    profile: Candidate | null;
    notifications: LocalNotifications;
    preferences: LocalPreferences;
  };
  /** 本机真实命中的 evidpath: 键名清单 */
  localKeys: string[];
  /** 不导出内容的敏感键名 */
  excludedKeys: string[];
  /** 未识别、只统计不导出内容的键名 */
  unknownKeys: string[];
  applications: ExportApplications;
}

/** 读取本机全部业务数据：坏 JSON / 残缺结构一律安全降级为空，绝不抛错 */
export function readLocalData(storage: AccountStorage): LocalDataSnapshot {
  const presentKeys = listEvidpathKeys(storage);
  const known = new Set<string>(Object.values(LOCAL_DATA_KEYS));
  const sensitive = new Set<string>(SENSITIVE_STORAGE_KEYS);

  const assistant = readPrefs(storage);

  return {
    profile: parseProfile(readKey(storage, LOCAL_DATA_KEYS.profile)),
    notifications: {
      readIds: parseReadIds(readKey(storage, LOCAL_DATA_KEYS.notificationsRead)),
      subscriptions: parseSubscriptions(readKey(storage, LOCAL_DATA_KEYS.notificationsSubscriptions)),
      statuses: parseStatuses(readKey(storage, LOCAL_DATA_KEYS.notificationsStatuses)),
    },
    preferences: {
      onboardingSeen: parseSeen(readKey(storage, LOCAL_DATA_KEYS.onboardingSeen)),
      onboardingSteps: parseSteps(readKey(storage, LOCAL_DATA_KEYS.onboardingSteps)),
      hintDismissed: assistant.hintDismissed,
      firstOpenDone: assistant.firstOpenDone,
    },
    presentKeys,
    excludedKeys: presentKeys.filter((key) => sensitive.has(key)),
    unknownKeys: presentKeys.filter((key) => !known.has(key) && !sensitive.has(key)),
  };
}

/** 本机是否有任何可清除/可导出的数据（档案 + 任一 evidpath: 键） */
export function hasLocalData(snapshot: LocalDataSnapshot): boolean {
  return snapshot.profile !== null || snapshot.presentKeys.length > 0;
}

function countCompletedSteps(steps: Record<OnboardingStepKey, boolean>): number {
  return ONBOARDING_STEP_KEYS.filter((key) => steps[key]).length;
}

/** 「我的数据」四行清单：档案 / 投递 / 偏好 / 通知各自的真实条数 */
export function buildInventory(
  snapshot: LocalDataSnapshot,
  applications: ApplicationSummary,
): InventoryRow[] {
  const profile = snapshot.profile;
  const completed = countCompletedSteps(snapshot.preferences.onboardingSteps);
  const assistantFlags =
    (snapshot.preferences.hintDismissed ? 1 : 0) + (snapshot.preferences.firstOpenDone ? 1 : 0);
  const { readIds, subscriptions, statuses } = snapshot.notifications;

  return [
    {
      key: 'profile',
      label: '档案',
      count: profile ? 1 : 0,
      unit: '份',
      scope: 'local',
      detail: profile
        ? `${profile.name} · 经历 ${profile.experiences.length} 段 · 技能 ${profile.skills.length} 项`
        : '本机暂无档案，简历解析并保存后才会写入本机',
    },
    {
      key: 'applications',
      label: '投递',
      count: applications.available ? applications.count : 0,
      unit: '条',
      scope: 'server',
      detail: applications.available
        ? '演示服务内存快照；不属于本机可清除数据，仅在演示服务重启时回到初始样例'
        : '演示服务暂不可用，本次未能读取投递记录（不影响本机数据导出）',
    },
    {
      key: 'preferences',
      label: '偏好',
      count: (snapshot.preferences.onboardingSeen ? 1 : 0) + completed + assistantFlags,
      unit: '项',
      scope: 'local',
      detail: `引导进度 ${completed}/${ONBOARDING_STEP_KEYS.length} 步 · 助手偏好 ${assistantFlags}/2 项`,
    },
    {
      key: 'notifications',
      label: '通知',
      count: readIds.length + subscriptions.length + Object.keys(statuses).length,
      unit: '条',
      scope: 'local',
      detail: `已读 ${readIds.length} · 订阅 ${subscriptions.length} · 状态基线 ${Object.keys(statuses).length}`,
    },
  ];
}

/** 投递记录投影：字段全部来自 GET /api/applications 返回值，不做任何补造 */
export function toExportApplication(item: ApplicationView): ExportApplication {
  return {
    id: typeof item?.id === 'string' ? item.id : '',
    jobId: typeof item?.jobId === 'string' ? item.jobId : '',
    status: typeof item?.status === 'string' ? item.status : '',
    note: typeof item?.note === 'string' ? item.note : '',
    appliedAt: typeof item?.appliedAt === 'string' ? item.appliedAt : null,
    updatedAt: typeof item?.updatedAt === 'string' ? item.updatedAt : '',
    jobTitle: typeof item?.job?.title === 'string' ? item.job.title : null,
  };
}

/** 组装导出 JSON：本机业务数据 + 本机真实键清单 + 投递快照（标注来源与是否读到） */
export function buildExportPayload(input: {
  snapshot: LocalDataSnapshot;
  applications: ExportApplications;
  exportedAt: string;
}): LocalExportPayload {
  const { snapshot, applications, exportedAt } = input;
  return {
    schema: 'evidpath.local-data-export',
    version: 1,
    mode: 'local-only',
    exportedAt,
    statement: LOCAL_MODE_STATEMENT,
    local: {
      profile: snapshot.profile,
      notifications: snapshot.notifications,
      preferences: snapshot.preferences,
    },
    localKeys: [...snapshot.presentKeys],
    excludedKeys: [...snapshot.excludedKeys],
    unknownKeys: [...snapshot.unknownKeys],
    applications: {
      source: applications.source,
      count: Array.isArray(applications.items) ? applications.items.length : 0,
      items: Array.isArray(applications.items) ? [...applications.items] : [],
    },
  };
}

/** 导出文件名：固定前缀 + 导出日期（YYYY-MM-DD），日期不可解析时回落 unknown-date */
export function exportFileName(exportedAt: string): string {
  const stamp = typeof exportedAt === 'string' ? exportedAt.slice(0, 10) : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(stamp) ? stamp : 'unknown-date';
  return `evidpath-my-data-${date}.json`;
}

/** 导出文本：两空格缩进，便于用户自己打开核对 */
export function serializeExport(payload: LocalExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

/**
 * 生成恢复写入计划：通知 / 偏好逐键覆盖为导入值（导入值缺省则删除该键）。
 * 档案键不在此处：档案统一经 profileStore.saveProfile 写入，才能触发既有订阅者刷新页面状态。
 */
export function buildRestoreWrites(input: {
  notifications: LocalNotifications;
  preferences: LocalPreferences;
}): KeyWrite[] {
  const { notifications, preferences } = input;
  const steps = {} as Record<OnboardingStepKey, boolean>;
  for (const key of ONBOARDING_STEP_KEYS) {
    steps[key] = preferences.onboardingSteps?.[key] === true;
  }
  const completed = countCompletedSteps(steps);
  return [
    {
      key: LOCAL_DATA_KEYS.notificationsRead,
      value: notifications.readIds.length > 0 ? JSON.stringify(notifications.readIds) : null,
    },
    {
      key: LOCAL_DATA_KEYS.notificationsSubscriptions,
      value:
        notifications.subscriptions.length > 0
          ? JSON.stringify(notifications.subscriptions)
          : null,
    },
    {
      key: LOCAL_DATA_KEYS.notificationsStatuses,
      value:
        Object.keys(notifications.statuses).length > 0
          ? JSON.stringify(notifications.statuses)
          : null,
    },
    { key: LOCAL_DATA_KEYS.onboardingSteps, value: completed > 0 ? serializeSteps(steps) : null },
    { key: LOCAL_DATA_KEYS.onboardingSeen, value: preferences.onboardingSeen ? '1' : null },
    { key: LOCAL_DATA_KEYS.assistantHintDismissed, value: preferences.hintDismissed ? '1' : null },
    {
      key: LOCAL_DATA_KEYS.assistantFirstOpenDone,
      value: preferences.firstOpenDone ? '1' : null,
    },
  ];
}

/**
 * 投递恢复计划：同一岗位已有记录则跳过（服务端对重复非终态记录返回 409），
 * 空 jobId、同批次重复岗位一并剔除，保证每条只用既有 createApplication 调用一次。
 */
export function planApplicationRestore(
  imported: readonly { jobId?: unknown; note?: unknown }[],
  existing: readonly { jobId?: unknown }[],
): { jobId: string; note: string }[] {
  const taken = new Set<string>();
  for (const item of existing) {
    const jobId = typeof item?.jobId === 'string' ? item.jobId.trim() : '';
    if (jobId) taken.add(jobId);
  }

  const plan: { jobId: string; note: string }[] = [];
  for (const item of imported) {
    const jobId = typeof item?.jobId === 'string' ? item.jobId.trim() : '';
    if (!jobId || taken.has(jobId)) continue;
    taken.add(jobId);
    plan.push({ jobId, note: typeof item.note === 'string' ? item.note.trim() : '' });
  }
  return plan;
}
