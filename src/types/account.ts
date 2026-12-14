// S54 账号持久化前端类型：登录用户、健康字段、简历版本与在线备份。
import type { ParsedResume } from './parsed';

/** 服务端公开用户信息：绝不含密码哈希、session token 或邮箱 */
export interface AuthUser {
  id: string;
  username: string;
  nickname: string;
}

/** GET /api/auth/me 与登录/注册成功信封 */
export interface AuthStatusResponse {
  authenticated: boolean;
  user: AuthUser | null;
}

/** GET /api/health 的账号扩展字段（只暴露开关与存储类型） */
export interface HealthResponse {
  status: string;
  service: string;
  runtime: string;
  platformPort: number | null;
  authEnabled: boolean;
  storageType: 'memory' | 'sqlite';
}

/** 简历版本列表项：不含原 PDF 字节与解析/编辑正文 */
export interface ResumeVersionMeta {
  id: string;
  name: string;
  originalFilename: string;
  fileSize: number;
  sha256: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 编辑稿载荷：服务端按版本号保存，恢复时按 sections 重新进入编辑器 */
export interface ResumeEditedPayload {
  version: 1;
  sections: {
    id: string;
    kind: string;
    title: string;
    body: string;
  }[];
}

/** 单个简历版本详情：解析结果 + 编辑稿 */
export interface ResumeVersionDetail extends ResumeVersionMeta {
  parsed: ParsedResume;
  edited: ResumeEditedPayload;
}

export interface ResumeVersionListResponse {
  source: 'user_store';
  count: number;
  items: ResumeVersionMeta[];
}

export interface ResumeVersionResponse {
  source: 'user_store';
  item: ResumeVersionMeta;
}

export interface ResumeVersionDetailResponse {
  source: 'user_store';
  item: ResumeVersionDetail;
}

/** POST /api/account/resumes 请求体：原 PDF 以 base64 传输，最大 5MB */
export interface SaveResumeVersionRequest {
  name: string;
  originalFilename: string;
  base64: string;
  parsed: ParsedResume;
  edited: ResumeEditedPayload;
  isDefault?: boolean;
}
