// S54 账号持久化：环境配置解析（纯函数，可单测）。
// 纪律：
// 1. 只有 EVIDPATH_AUTH_ENABLED=1 才启用 SQLite 账号模式；未开启时旧 Node 20 部署零影响。
// 2. EVIDPATH_DATA_DIR 必须是仓库外的绝对/相对目录；仓库内目录直接拒绝，避免数据库进 Git 或被静态托管。
// 3. Cookie Secure 默认只在显式 https 公网 Origin 或 EVIDPATH_COOKIE_SECURE=1 时开启；
//    本地 HTTP 联调不强制 Secure，否则浏览器不会回传 Cookie。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const AUTH_ENV_KEYS = {
  enabled: 'EVIDPATH_AUTH_ENABLED',
  dataDir: 'EVIDPATH_DATA_DIR',
  publicOrigin: 'EVIDPATH_PUBLIC_ORIGIN',
  cookieSecure: 'EVIDPATH_COOKIE_SECURE',
  trustProxyLoopback: 'EVIDPATH_TRUST_PROXY_LOOPBACK',
  host: 'HOST',
};

/** 认证开关：严格等于 '1'，其余值（含缺失）一律不启用 */
export function isAuthEnabled(env = process.env) {
  return env?.[AUTH_ENV_KEYS.enabled] === '1';
}

/** 数据目录是否落在仓库内（含仓库根本身） */
export function isInsideRepo(dir, repoRoot = REPO_ROOT) {
  const relative = path.relative(repoRoot, path.resolve(dir));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function normalizeOrigin(value) {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  try {
    const url = new URL(value.trim());
    if (!url.origin || url.origin === 'null') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * 解析认证运行配置。未启用时只返回 enabled=false，不要求数据目录，保证旧部署可启动。
 * @param {NodeJS.ProcessEnv} env
 */
export function resolveAuthConfig(env = process.env, { repoRoot = REPO_ROOT } = {}) {
  if (!isAuthEnabled(env)) {
    return {
      enabled: false,
      dataDir: null,
      publicOrigin: null,
      cookieSecure: false,
      trustProxyLoopback: false,
      host: null,
    };
  }

  const rawDataDir = typeof env?.[AUTH_ENV_KEYS.dataDir] === 'string' ? env[AUTH_ENV_KEYS.dataDir].trim() : '';
  if (!rawDataDir) {
    throw new Error(
      'EVIDPATH_AUTH_ENABLED=1 时必须设置 EVIDPATH_DATA_DIR（仓库外的数据根目录，例如 /var/lib/evidpath）',
    );
  }
  const dataDir = path.resolve(rawDataDir);
  if (isInsideRepo(dataDir, repoRoot)) {
    throw new Error(`EVIDPATH_DATA_DIR 不能位于代码仓库内：${dataDir}`);
  }

  const publicOrigin = normalizeOrigin(env?.[AUTH_ENV_KEYS.publicOrigin]);
  const secureFlag = env?.[AUTH_ENV_KEYS.cookieSecure];
  const cookieSecure =
    secureFlag === '1' || (secureFlag !== '0' && publicOrigin !== null && publicOrigin.startsWith('https://'));

  // 只有显式开启且直连方确为 loopback 时才读取 X-Forwarded-For；默认关闭，绝不无条件信任代理头
  const trustProxyLoopback = env?.[AUTH_ENV_KEYS.trustProxyLoopback] === '1';
  const host = typeof env?.[AUTH_ENV_KEYS.host] === 'string' ? env[AUTH_ENV_KEYS.host].trim() || null : null;

  return {
    enabled: true,
    dataDir,
    publicOrigin,
    cookieSecure,
    trustProxyLoopback,
    host,
  };
}

export { REPO_ROOT };
