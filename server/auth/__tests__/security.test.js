// S54 会话 token / Cookie / CSRF：纯函数全矩阵。
import { describe, expect, it } from 'vitest';
import {
  AUTH_COOKIE_NAME,
  clearSessionCookie,
  evaluateCsrf,
  generateSessionToken,
  hashSessionToken,
  parseCookieHeader,
  readSessionCookie,
  resolveClientIp,
  serializeSessionCookie,
} from '../security.js';

function request(overrides = {}) {
  return {
    method: 'POST',
    headers: {},
    socket: { encrypted: false },
    ...overrides,
  };
}

describe('session token 与 Cookie', () => {
  it('token 是 32 字节随机值的 base64url，两次生成不同，数据库只存哈希', () => {
    const first = generateSessionToken();
    const second = generateSessionToken();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashSessionToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSessionToken(first)).toBe(hashSessionToken(first));
    expect(hashSessionToken(first)).not.toContain(first);
  });

  it('Cookie 固定 HttpOnly + SameSite=Lax + Path=/，HTTPS 模式追加 Secure', () => {
    const plain = serializeSessionCookie('token-value', { secure: false, maxAgeMs: 60_000 });
    expect(plain).toContain(`${AUTH_COOKIE_NAME}=token-value`);
    expect(plain).toContain('HttpOnly');
    expect(plain).toContain('SameSite=Lax');
    expect(plain).toContain('Path=/');
    expect(plain).toContain('Max-Age=60');
    expect(plain).not.toContain('Secure');

    const secure = serializeSessionCookie('token-value', { secure: true, maxAgeMs: 60_000 });
    expect(secure).toContain('Secure');

    expect(clearSessionCookie({ secure: true })).toContain('Max-Age=0');
  });

  it('Cookie 解析：同名键取第一个、忽略无等号片段，无 session 时返回 null', () => {
    const jar = parseCookieHeader('a=1; evidpath_session=abc; evidpath_session=zzz; broken');
    expect(jar.a).toBe('1');
    expect(jar[AUTH_COOKIE_NAME]).toBe('abc');
    expect(readSessionCookie('a=1; evidpath_session=abc')).toBe('abc');
    expect(readSessionCookie('a=1')).toBeNull();
    expect(readSessionCookie(undefined)).toBeNull();
  });
});

describe('CSRF：同源 Origin / Fetch Metadata', () => {
  it('GET/HEAD 一律放行，状态修改必须有同源信号', () => {
    expect(evaluateCsrf(request({ method: 'GET' })).ok).toBe(true);
    expect(evaluateCsrf(request({ method: 'HEAD' })).ok).toBe(true);
    expect(evaluateCsrf(request({ method: 'OPTIONS' })).ok).toBe(true);
  });

  it('Origin 与请求 Host 一致：放行；跨站 Origin：拒绝', () => {
    const same = evaluateCsrf(
      request({
        headers: { origin: 'http://127.0.0.1:43961', host: '127.0.0.1:43961' },
      }),
    );
    expect(same.ok).toBe(true);

    const cross = evaluateCsrf(
      request({
        headers: { origin: 'https://evil.example', host: '127.0.0.1:43961' },
      }),
    );
    expect(cross.ok).toBe(false);
    expect(cross.code).toBe('csrf_origin_rejected');
  });

  it('显式 EVIDPATH_PUBLIC_ORIGIN 可作为 HTTPS 反代的同源白名单', () => {
    const behindProxy = evaluateCsrf(
      request({
        headers: { origin: 'https://evidpath.example.com', host: '127.0.0.1:3017' },
      }),
      { publicOrigin: 'https://evidpath.example.com' },
    );
    expect(behindProxy.ok).toBe(true);
  });

  it('无 Origin 时 Sec-Fetch-Site 必须 same-origin/none；两者都缺失拒绝', () => {
    expect(
      evaluateCsrf(request({ headers: { 'sec-fetch-site': 'same-origin' } })).ok,
    ).toBe(true);
    expect(evaluateCsrf(request({ headers: { 'sec-fetch-site': 'none' } })).ok).toBe(true);

    const crossSite = evaluateCsrf(request({ headers: { 'sec-fetch-site': 'cross-site' } }));
    expect(crossSite.ok).toBe(false);
    expect(crossSite.code).toBe('csrf_fetch_metadata_rejected');

    const missing = evaluateCsrf(request());
    expect(missing.ok).toBe(false);
    expect(missing.code).toBe('csrf_origin_missing');
  });

  it('不信任 X-Forwarded-Host 等代理头：伪造头不改变同源判断', () => {
    const verdict = evaluateCsrf(
      request({
        headers: {
          origin: 'https://evil.example',
          host: '127.0.0.1:43961',
          'x-forwarded-host': 'evil.example',
          'x-forwarded-proto': 'https',
        },
      }),
    );
    expect(verdict.ok).toBe(false);
  });
});

describe('真实客户端 IP：仅显式信任同机 loopback 反代', () => {
  function ipRequest(socketIp, xff) {
    return {
      socket: { remoteAddress: socketIp },
      headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
    };
  }

  it('默认不信任 XFF：直接返回 socket 地址', () => {
    expect(resolveClientIp(ipRequest('127.0.0.1', '203.0.113.9'))).toBe('127.0.0.1');
    expect(resolveClientIp(ipRequest('10.0.0.2', '203.0.113.9'))).toBe('10.0.0.2');
  });

  it('开启信任且直连为 loopback 时，取 XFF 右侧第一个非 loopback 地址', () => {
    expect(
      resolveClientIp(ipRequest('127.0.0.1', '1.1.1.1, 203.0.113.9'), {
        trustProxyLoopback: true,
      }),
    ).toBe('203.0.113.9');
    expect(
      resolveClientIp(ipRequest('::1', '2001:db8::1'), { trustProxyLoopback: true }),
    ).toBe('2001:db8::1');
    expect(
      resolveClientIp(ipRequest('::ffff:127.0.0.1', '198.51.100.7'), {
        trustProxyLoopback: true,
      }),
    ).toBe('198.51.100.7');
  });

  it('开启信任但直连不是 loopback 时仍忽略 XFF；全 loopback/畸形链回退 socket', () => {
    expect(
      resolveClientIp(ipRequest('203.0.113.5', '1.1.1.1'), { trustProxyLoopback: true }),
    ).toBe('203.0.113.5');
    expect(
      resolveClientIp(ipRequest('127.0.0.1', '127.0.0.1, ::1'), { trustProxyLoopback: true }),
    ).toBe('127.0.0.1');
    expect(
      resolveClientIp(ipRequest('127.0.0.1', 'not-an-ip'), { trustProxyLoopback: true }),
    ).toBe('127.0.0.1');
    expect(resolveClientIp(ipRequest('127.0.0.1'), { trustProxyLoopback: true })).toBe('127.0.0.1');
  });
});
