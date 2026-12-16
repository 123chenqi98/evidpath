// S54 登录注册纯逻辑：表单校验、错误文案、档案补丁与 base64 转换。
// 纪律：不 import React/DOM/fetch；node 环境可直接单测。
import type { Candidate, SaveCandidateRequest } from '@/types';
import { ApiError } from '@/lib/api';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 24;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const NICKNAME_MAX_LENGTH = 32;
export const USERNAME_PATTERN = /^[A-Za-z0-9_]+$/;

export interface LoginFormInput {
  username: string;
  password: string;
}

export interface RegisterFormInput extends LoginFormInput {
  nickname: string;
}

/** 私有页登录门禁所需的最小状态（避免 authModel 反向依赖 authStore） */
export interface AuthGateInput {
  /** health/me 首轮探测是否完成 */
  ready: boolean;
  /** 服务端是否开启账号模式 */
  enabled: boolean;
  /** 当前登录用户，未登录为 null */
  user: unknown;
}

/**
 * S62 私有页登录门禁判定：只有「探测完成 + 账号模式开启 + 未登录」才展示登录引导。
 * 探测未完成时不闪烁登录卡片，未开启账号模式时保持原有游客行为；会话失效（401）后同样命中。
 */
export function needsLoginGate(auth: AuthGateInput): boolean {
  return Boolean(auth.ready && auth.enabled && !auth.user);
}

/** 登录表单校验：返回第一条错误文案，全部合法返回 null */
export function validateLoginForm(input: LoginFormInput): string | null {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  if (!username) return '请输入用户名';
  if (typeof input.password !== 'string' || input.password.length === 0) return '请输入密码';
  return null;
}

/** 注册表单校验：用户名规则与密码长度必须与服务端一致 */
export function validateRegisterForm(input: RegisterFormInput): string | null {
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    return `用户名长度需为 ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} 位`;
  }
  if (!USERNAME_PATTERN.test(username)) {
    return '用户名只能包含字母、数字与下划线';
  }
  if (typeof input.password !== 'string' || input.password.length < PASSWORD_MIN_LENGTH) {
    return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  }
  if (input.password.length > PASSWORD_MAX_LENGTH) {
    return `密码不能超过 ${PASSWORD_MAX_LENGTH} 位`;
  }
  if (typeof input.nickname === 'string' && input.nickname.trim().length > NICKNAME_MAX_LENGTH) {
    return `昵称不能超过 ${NICKNAME_MAX_LENGTH} 个字符`;
  }
  return null;
}

/** 认证错误 → 面向用户的一句话：服务端的 invalid_credentials 统一提示，不暴露账号是否存在 */
export function authErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'invalid_credentials':
        return '用户名或密码不正确';
      case 'username_taken':
        return '该用户名已被注册，请换一个';
      case 'invalid_username':
      case 'invalid_password':
      case 'invalid_nickname':
        return err.message;
      case 'rate_limited':
        return err.message;
      case 'auth_required':
        return '请先登录后再使用该功能';
      case 'csrf_origin_rejected':
      case 'csrf_fetch_metadata_rejected':
      case 'csrf_origin_missing':
        return '请求来源校验失败，请刷新页面后重试';
      case 'demo_reset_disabled':
        return '账号模式下不提供数据重置';
      default:
        return err.message;
    }
  }
  if (err instanceof Error) {
    if (/failed to fetch|networkerror|load failed/i.test(err.message)) {
      return '无法连接服务，请检查网络后重试';
    }
    return err.message;
  }
  return '操作失败，请稍后重试';
}

/** Candidate → PUT /api/candidate 的可编辑字段补丁；id/source 由服务端托管 */
export function buildProfilePatch(profile: Candidate): SaveCandidateRequest {
  return {
    name: profile.name,
    education: profile.education,
    cohort: profile.cohort,
    targetDirections: [...profile.targetDirections],
    preferredCities: [...profile.preferredCities],
    skills: [...profile.skills],
    experiences: profile.experiences.map((item) => ({
      ...item,
      metrics: [...item.metrics],
    })),
  };
}

/** 二进制 → base64（分块，避免 5MB 文件触发 String.fromCharCode 参数上限） */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

/** 文件大小展示：<1MB 用 KB，其余一位小数 MB */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 简历版本时间展示：ISO → YYYY-MM-DD HH:mm，无法解析时原样返回 */
export function formatVersionTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
