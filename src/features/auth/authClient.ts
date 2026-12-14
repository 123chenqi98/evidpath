// S54 账号接口封装：只走同源 /api，Cookie 由浏览器自动携带。
// 纪律：所有错误统一走 {error:{code,message}} 信封，本文件不持久化任何 token。
import { readEnvelopeError } from '@/lib/api';
import type {
  AuthStatusResponse,
  AuthUser,
  HealthResponse,
  ResumeVersionDetail,
  ResumeVersionDetailResponse,
  ResumeVersionListResponse,
  ResumeVersionMeta,
  ResumeVersionResponse,
  SaveResumeVersionRequest,
} from '@/types';
import { bytesToBase64 } from './authModel';

/** GET /api/health：认证开关与存储类型（唯一运行时事实源） */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as HealthResponse;
}

export async function fetchAuthMe(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/me');
  if (!res.ok) return readEnvelopeError(res);
  return (await res.json()) as AuthStatusResponse;
}

async function postAuth(url: string, body: Record<string, unknown>): Promise<AuthUser> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) return readEnvelopeError(res);
  const payload = (await res.json()) as AuthStatusResponse;
  if (!payload.user) throw new Error('服务端未返回登录用户');
  return payload.user;
}

export async function loginRequest(username: string, password: string): Promise<AuthUser> {
  return postAuth('/api/auth/login', { username, password });
}

export async function registerRequest(
  username: string,
  password: string,
  nickname: string,
): Promise<AuthUser> {
  return postAuth('/api/auth/register', { username, password, nickname });
}

export async function logoutRequest(): Promise<void> {
  const res = await fetch('/api/auth/logout', { method: 'POST' });
  if (!res.ok) return readEnvelopeError(res);
}

export async function fetchResumeVersions(): Promise<ResumeVersionMeta[]> {
  const res = await fetch('/api/account/resumes');
  if (!res.ok) return readEnvelopeError(res);
  const body = (await res.json()) as ResumeVersionListResponse;
  return body.items;
}

export async function fetchResumeVersion(id: string): Promise<ResumeVersionDetail> {
  const res = await fetch(`/api/account/resumes/${encodeURIComponent(id)}`);
  if (!res.ok) return readEnvelopeError(res);
  const body = (await res.json()) as ResumeVersionDetailResponse;
  return body.item;
}

/** 保存原 PDF + 解析结果 + 编辑稿；File 在浏览器端转 base64，不新增任何依赖 */
export async function saveResumeVersion(input: {
  file: Blob;
  filename: string;
  name: string;
  parsed: SaveResumeVersionRequest['parsed'];
  edited: SaveResumeVersionRequest['edited'];
  isDefault?: boolean;
}): Promise<ResumeVersionMeta> {
  const buffer = new Uint8Array(await input.file.arrayBuffer());
  const payload: SaveResumeVersionRequest = {
    name: input.name,
    originalFilename: input.filename,
    base64: bytesToBase64(buffer),
    parsed: input.parsed,
    edited: input.edited,
    isDefault: input.isDefault === true,
  };
  const res = await fetch('/api/account/resumes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) return readEnvelopeError(res);
  const body = (await res.json()) as ResumeVersionResponse;
  return body.item;
}

export async function renameResumeVersion(id: string, name: string): Promise<ResumeVersionMeta> {
  const res = await fetch(`/api/account/resumes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) return readEnvelopeError(res);
  const body = (await res.json()) as ResumeVersionResponse;
  return body.item;
}

export async function setDefaultResumeVersion(id: string): Promise<ResumeVersionMeta> {
  const res = await fetch(`/api/account/resumes/${encodeURIComponent(id)}/default`, {
    method: 'POST',
  });
  if (!res.ok) return readEnvelopeError(res);
  const body = (await res.json()) as ResumeVersionResponse;
  return body.item;
}

/** 下载原件：返回 Blob，由组件触发 a[download]，不在前端缓存 PDF 字节 */
export async function downloadResumeOriginal(id: string): Promise<Blob> {
  const res = await fetch(`/api/account/resumes/${encodeURIComponent(id)}/original`);
  if (!res.ok) return readEnvelopeError(res);
  return res.blob();
}
