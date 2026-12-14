// S54 会话 token / Cookie / CSRF 纯函数。
// 纪律：
// 1. session token 只由服务器生成随机字节，数据库只存 sha256 哈希；Cookie 值为原始 token。
// 2. Cookie 固定 HttpOnly + SameSite=Lax + Path=/；HTTPS 模式额外 Secure。
// 3. 跨站写入用 Origin / Sec-Fetch-Site 双信号判断，绝不读取 X-Forwarded-* 等可伪造代理头。
import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';

export const AUTH_COOKIE_NAME = 'evidpath_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_TOKEN_BYTES = 32;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 生成不透明随机 token（base64url，43 字符），不携带任何用户信息 */
export function generateSessionToken(randomBytesImpl = randomBytes) {
  return randomBytesImpl(SESSION_TOKEN_BYTES).toString('base64url');
}

/** 数据库只存该哈希：即便数据库泄露也无法直接复用 Cookie */
export function hashSessionToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/** 宽松解析 Cookie 头：同名键取第一个，值不做 decode（token 为 base64url 无保留字符） */
export function parseCookieHeader(header) {
  const jar = {};
  if (typeof header !== 'string' || header.length === 0) return jar;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key || Object.prototype.hasOwnProperty.call(jar, key)) continue;
    jar[key] = value;
  }
  return jar;
}

export function readSessionCookie(header) {
  const token = parseCookieHeader(header)[AUTH_COOKIE_NAME];
  return typeof token === 'string' && token.length > 0 ? token : null;
}

/** Set-Cookie 序列化：Max-Age 秒级；生产 HTTPS 时 secure=true */
export function serializeSessionCookie(token, { secure = false, maxAgeMs = SESSION_TTL_MS } = {}) {
  const parts = [
    `${AUTH_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** 登出清 Cookie：Max-Age=0，其余属性与写入时一致 */
export function clearSessionCookie({ secure = false } = {}) {
  return serializeSessionCookie('', { secure, maxAgeMs: 0 });
}

function normalizeOrigin(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * 判断一次状态修改请求是否同源。
 * - 有 Origin：必须精确命中「请求自身协议+Host」或显式 EVIDPATH_PUBLIC_ORIGIN；
 * - 无 Origin：Sec-Fetch-Site 必须为 same-origin / none；
 * - 两者都缺失：拒绝（明确要求 OrgIN/Fetch Metadata 之一）。
 */
export function evaluateCsrf(req, { publicOrigin = null } = {}) {
  const method = String(req?.method ?? 'GET').toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return { ok: true, code: null, message: '' };
  }

  const origin = normalizeOrigin(req?.headers?.origin);
  const secFetchSite = req?.headers?.['sec-fetch-site'];
  const host = req?.headers?.host;
  const protocol = req?.socket?.encrypted ? 'https' : 'http';
  const selfOrigin = typeof host === 'string' && host.length > 0 ? `${protocol}://${host}` : null;

  if (origin !== null) {
    const allowed = new Set([selfOrigin, normalizeOrigin(publicOrigin)].filter(Boolean));
    if (allowed.has(origin)) return { ok: true, code: null, message: '' };
    return {
      ok: false,
      code: 'csrf_origin_rejected',
      message: '跨站请求被拒绝：Origin 与当前站点不一致',
    };
  }

  if (secFetchSite === 'same-origin' || secFetchSite === 'none') {
    return { ok: true, code: null, message: '' };
  }
  if (typeof secFetchSite === 'string' && secFetchSite.length > 0) {
    return {
      ok: false,
      code: 'csrf_fetch_metadata_rejected',
      message: '跨站请求被拒绝：Sec-Fetch-Site 不是同源',
    };
  }

  return {
    ok: false,
    code: 'csrf_origin_missing',
    message: '状态修改请求缺少 Origin 或 Sec-Fetch-Site 同源信号',
  };
}

/** 默认导出给测试复用的常量：避免测试散落硬编码 */
export const CSRF_SAFE_METHODS = [...SAFE_METHODS];

/** 判断地址是否为回环（nginx 与 Node 同机时的连接来源） */
export function isLoopbackAddress(value) {
  const ip = normalizeIp(value);
  if (!ip) return false;
  return ip === '::1' || ip.startsWith('127.');
}

function normalizeIp(value) {
  if (typeof value !== 'string') return null;
  let candidate = value.trim();
  if (!candidate) return null;
  if (candidate.startsWith('[')) {
    const end = candidate.indexOf(']');
    if (end <= 0) return null;
    candidate = candidate.slice(1, end);
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // IPv4:port（部分代理会带端口），IPv6 不会被这条规则误伤
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }
  if (candidate.toLowerCase().startsWith('::ffff:')) {
    candidate = candidate.slice(7);
  }
  return isIP(candidate) ? candidate : null;
}

/**
 * 解析真实客户端地址。
 * - 默认只信 socket.remoteAddress，绝不无条件信任 X-Forwarded-For；
 * - 仅当 EVIDPATH_TRUST_PROXY_LOOPBACK=1 且直连方是 loopback（同机 nginx）时，
 *   从 XFF 右往左跳过可信 loopback，取第一个非 loopback 地址（左侧可被客户端伪造）。
 * - 任何跳格式非法时回退 socket 地址，避免把垃圾串写进限流键。
 */
export function resolveClientIp(req, { trustProxyLoopback = false } = {}) {
  const socketIp = req?.socket?.remoteAddress ?? 'unknown';
  if (!trustProxyLoopback || !isLoopbackAddress(socketIp)) {
    return socketIp;
  }
  const header = req?.headers?.['x-forwarded-for'];
  if (typeof header !== 'string' || header.trim().length === 0) {
    return socketIp;
  }
  const hops = header
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean)
    .slice(0, 20);
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const ip = normalizeIp(hops[index]);
    if (!ip) return socketIp;
    if (isLoopbackAddress(ip)) continue;
    return ip;
  }
  return socketIp;
}
