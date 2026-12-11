// S43 账号与数据自主权：迁移码编解码（纯函数，不碰 DOM、不触网、不读存储）。
// 纪律：
// 1. 迁移码只装业务数据（档案 / 投递 / 通知 / 偏好），绝不含任何密钥：助手模型 Key 类配置在
//    accountModel 已被排除，本模块只编码调用方传入的快照内容，不额外读任何存储；
// 2. 不新增依赖：UTF-8 → base64url 只用平台内建 TextEncoder / btoa / atob，浏览器与 node 同构可测；
// 3. 码面自带校验位：正文任一字符被改动后解码返回 checksum 失败，脏数据不会写进本机。
import type { Candidate } from '@/types';
import { isCandidateShape } from '@/features/profile/profileStore';
import type { LocalDataSnapshot, LocalNotifications, LocalPreferences } from './accountModel';

/** 迁移码固定前缀与版本：版本不同直接判为不兼容，不猜字段 */
export const MIGRATION_CODE_PREFIX = 'EVIDPATH1';
export const MIGRATION_PAYLOAD_VERSION = 1;

/** 迁移码里的投递条目：只保留重建记录必需的岗位与备注（status 仅作展示，导入时由服务端状态机决定） */
export interface MigrationApplication {
  jobId: string;
  note: string;
  status: string;
}

export interface MigrationPayload {
  version: typeof MIGRATION_PAYLOAD_VERSION;
  createdAt: string;
  profile: Candidate | null;
  applications: MigrationApplication[];
  notifications: LocalNotifications;
  preferences: LocalPreferences;
}

export type MigrationDecodeFailure = 'empty' | 'format' | 'checksum' | 'payload';

export type MigrationDecodeResult =
  | { ok: true; payload: MigrationPayload }
  | { ok: false; reason: MigrationDecodeFailure };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** 组装迁移载荷：档案 + 投递 + 通知 + 偏好，空 jobId 与重复岗位在这里就被剔除 */
export function buildMigrationPayload(input: {
  snapshot: LocalDataSnapshot;
  applications: readonly { jobId?: unknown; note?: unknown; status?: unknown }[];
  createdAt: string;
}): MigrationPayload {
  const { snapshot, applications, createdAt } = input;
  const seen = new Set<string>();
  const list: MigrationApplication[] = [];
  for (const item of Array.isArray(applications) ? applications : []) {
    const jobId = typeof item?.jobId === 'string' ? item.jobId.trim() : '';
    if (!jobId || seen.has(jobId)) continue;
    seen.add(jobId);
    list.push({
      jobId,
      note: typeof item.note === 'string' ? item.note : '',
      status: typeof item.status === 'string' ? item.status : '',
    });
  }

  return {
    version: MIGRATION_PAYLOAD_VERSION,
    createdAt,
    profile: snapshot.profile,
    applications: list,
    notifications: {
      readIds: [...snapshot.notifications.readIds],
      subscriptions: snapshot.notifications.subscriptions.map((item) => ({ ...item })),
      statuses: { ...snapshot.notifications.statuses },
    },
    preferences: {
      onboardingSeen: snapshot.preferences.onboardingSeen,
      onboardingSteps: { ...snapshot.preferences.onboardingSteps },
      hintDismissed: snapshot.preferences.hintDismissed,
      firstOpenDone: snapshot.preferences.firstOpenDone,
    },
  };
}

/** 载荷结构守卫：版本、档案形状、投递、通知、偏好逐项校验，任何一项不符都判为脏码 */
export function isMigrationPayload(value: unknown): value is MigrationPayload {
  if (!isRecord(value)) return false;
  if (value.version !== MIGRATION_PAYLOAD_VERSION) return false;
  if (typeof value.createdAt !== 'string' || value.createdAt.length === 0) return false;
  if (value.profile !== null && !isCandidateShape(value.profile)) return false;

  if (!Array.isArray(value.applications)) return false;
  for (const item of value.applications) {
    if (!isRecord(item)) return false;
    if (typeof item.jobId !== 'string' || item.jobId.trim().length === 0) return false;
    if (typeof item.note !== 'string') return false;
    if (typeof item.status !== 'string') return false;
  }

  const notifications = value.notifications;
  if (!isRecord(notifications)) return false;
  if (!isStringArray(notifications.readIds)) return false;
  if (!Array.isArray(notifications.subscriptions)) return false;
  for (const item of notifications.subscriptions) {
    if (!isRecord(item)) return false;
    if (typeof item.id !== 'string' || typeof item.city !== 'string') return false;
    if (typeof item.direction !== 'string' || typeof item.createdAt !== 'string') return false;
  }
  if (!isRecord(notifications.statuses)) return false;
  for (const status of Object.values(notifications.statuses)) {
    if (typeof status !== 'string') return false;
  }

  const preferences = value.preferences;
  if (!isRecord(preferences)) return false;
  if (typeof preferences.onboardingSeen !== 'boolean') return false;
  if (typeof preferences.hintDismissed !== 'boolean') return false;
  if (typeof preferences.firstOpenDone !== 'boolean') return false;
  if (!isRecord(preferences.onboardingSteps)) return false;
  for (const step of Object.values(preferences.onboardingSteps)) {
    if (typeof step !== 'boolean') return false;
  }

  return true;
}

/** FNV-1a 32 位校验位：只用于发现粘贴串被截断/改字，不是加密，更不是密钥 */
function checksum(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** UTF-8 文本 → base64url（去掉 = 填充，换成 - _，便于聊天工具与输入框传递） */
export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url → UTF-8 文本；非法输入返回 null，由调用方判为格式错误 */
export function fromBase64Url(code: string): string | null {
  try {
    const normalized = code.replace(/-/g, '+').replace(/_/g, '/');
    const padding = (4 - (normalized.length % 4)) % 4;
    const binary = atob(normalized + '='.repeat(padding));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** 生成迁移码：EVIDPATH1.<校验位>.<base64url 正文> */
export function encodeMigrationCode(payload: MigrationPayload): string {
  const body = toBase64Url(JSON.stringify(payload));
  return `${MIGRATION_CODE_PREFIX}.${checksum(body)}.${body}`;
}

/** 粘贴容错：迁移码正文不含空白，去掉所有空白后解析，避免换行导致误判 */
function normalizeCode(raw: string): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, '') : '';
}

/** 解析迁移码：逐层返回明确失败原因，绝不把半截/被改动的数据当成有效载荷 */
export function decodeMigrationCode(raw: string): MigrationDecodeResult {
  const code = normalizeCode(raw);
  if (code.length === 0) return { ok: false, reason: 'empty' };

  const parts = code.split('.');
  if (parts.length !== 3 || parts[0] !== MIGRATION_CODE_PREFIX) {
    return { ok: false, reason: 'format' };
  }

  const [, digit, body] = parts;
  if (!body) return { ok: false, reason: 'format' };
  if (checksum(body) !== digit) return { ok: false, reason: 'checksum' };

  const text = fromBase64Url(body);
  if (text === null) return { ok: false, reason: 'format' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'format' };
  }
  if (!isMigrationPayload(parsed)) return { ok: false, reason: 'payload' };

  return { ok: true, payload: parsed };
}
