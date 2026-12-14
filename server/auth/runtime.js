// S54 认证运行时装配：配置 → SQLite → 服务 → Express 中间件。
// 纪律：未开启认证时直接返回 enabled=false，不 import node:sqlite、不创建任何目录。
import { resolveAuthConfig } from './config.js';
import { openAuthDatabase } from './database.js';
import { createAuthService } from './authService.js';
import { evaluateCsrf, readSessionCookie } from './security.js';

/**
 * @param {object} [opts]
 * @param {NodeJS.ProcessEnv} [opts.env]
 * @param {() => number} [opts.clock]
 */
export async function createAuthRuntime({ env = process.env, clock = () => Date.now() } = {}) {
  const config = resolveAuthConfig(env);
  if (!config.enabled) {
    return {
      enabled: false,
      storageType: 'memory',
      config,
      db: null,
      service: null,
      stores: null,
    };
  }

  const isoNow = () => new Date(clock()).toISOString();
  const { db, dbPath } = await openAuthDatabase({ dataDir: config.dataDir });
  const service = await createAuthService({ db, clock, isoNow });
  const stores = {
    users: service.users,
  };

  /** 每个 /api 请求解析 Cookie：命中会话挂 req.auth.user；无 Cookie/过期保持 null */
  function attachSession(req, _res, next) {
    req.auth = { token: null, session: null, user: null };
    try {
      const token = readSessionCookie(req.headers.cookie);
      if (token) {
        req.auth.token = token;
        const hit = service.authenticate(token);
        if (hit) {
          req.auth.session = hit.session;
          req.auth.user = hit.user;
        }
      }
    } catch (err) {
      // 会话解析失败按未登录处理，不把存储异常升级为 500，也不打印 Cookie
      console.warn('[auth] session parse failed:', err?.name ?? 'error');
    }
    next();
  }

  /** 私有接口门禁：未登录 401，绝不回落共享内存示例数据 */
  function requireUser(req, res, next) {
    if (!req.auth?.user) {
      return res.status(401).json({ error: { code: 'auth_required', message: '请先登录后使用该功能' } });
    }
    return next();
  }

  /** 状态修改请求同源校验：失败 403，GET/HEAD 放行 */
  function csrfGuard(req, res, next) {
    const verdict = evaluateCsrf(req, { publicOrigin: config.publicOrigin });
    if (!verdict.ok) {
      return res.status(403).json({ error: { code: verdict.code, message: verdict.message } });
    }
    return next();
  }

  return {
    enabled: true,
    storageType: 'sqlite',
    config,
    db,
    dbPath,
    service,
    stores,
    attachSession,
    requireUser,
    csrfGuard,
    cookieSecure: config.cookieSecure,
    sessionTtlMs: service.sessionTtlMs,
  };
}
