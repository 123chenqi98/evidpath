// S54 认证配置：默认关闭、数据目录必须在仓库外、HTTPS Cookie 与可信代理开关。
import { describe, expect, it } from 'vitest';
import { isAuthEnabled, isInsideRepo, resolveAuthConfig } from '../config.js';

describe('认证环境配置', () => {
  it('默认关闭：不要求数据目录，不加载 SQLite', () => {
    expect(isAuthEnabled({})).toBe(false);
    expect(isAuthEnabled({ EVIDPATH_AUTH_ENABLED: 'true' })).toBe(false);
    const config = resolveAuthConfig({});
    expect(config).toMatchObject({
      enabled: false,
      dataDir: null,
      cookieSecure: false,
      trustProxyLoopback: false,
    });
  });

  it('开启时必须给仓库外数据目录，仓库内目录直接拒绝', () => {
    expect(() => resolveAuthConfig({ EVIDPATH_AUTH_ENABLED: '1' })).toThrow(/EVIDPATH_DATA_DIR/);
    expect(
      isInsideRepo('/Users/bytedance/Desktop/Trae AI大学生创造力大赛/evidpath/data'),
    ).toBe(true);
    expect(() =>
      resolveAuthConfig(
        {
          EVIDPATH_AUTH_ENABLED: '1',
          EVIDPATH_DATA_DIR: '/Users/bytedance/Desktop/Trae AI大学生创造力大赛/evidpath/data',
        },
        { repoRoot: '/Users/bytedance/Desktop/Trae AI大学生创造力大赛/evidpath' },
      ),
    ).toThrow(/不能位于代码仓库内/);
  });

  it('HTTPS 公网 Origin 默认开启 Secure Cookie；可信代理需显式开启', () => {
    const config = resolveAuthConfig({
      EVIDPATH_AUTH_ENABLED: '1',
      EVIDPATH_DATA_DIR: '/tmp/evidpath-auth-config-test',
      EVIDPATH_PUBLIC_ORIGIN: 'https://evidpath.example.com/path',
      HOST: '127.0.0.1',
    });
    expect(config.enabled).toBe(true);
    expect(config.publicOrigin).toBe('https://evidpath.example.com');
    expect(config.cookieSecure).toBe(true);
    expect(config.trustProxyLoopback).toBe(false);
    expect(config.host).toBe('127.0.0.1');

    const httpConfig = resolveAuthConfig({
      EVIDPATH_AUTH_ENABLED: '1',
      EVIDPATH_DATA_DIR: '/tmp/evidpath-auth-config-test',
      EVIDPATH_PUBLIC_ORIGIN: 'http://127.0.0.1:5173',
      EVIDPATH_COOKIE_SECURE: '0',
      EVIDPATH_TRUST_PROXY_LOOPBACK: '1',
    });
    expect(httpConfig.cookieSecure).toBe(false);
    expect(httpConfig.trustProxyLoopback).toBe(true);
  });
});
