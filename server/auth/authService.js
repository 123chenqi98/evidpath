// S54 注册 / 登录 / 会话服务：统一错误提示、限流、scrypt 校验。
// 纪律：
// 1. 登录失败一律返回 invalid_credentials，不区分「用户不存在」与「密码错误」；
// 2. session token 只哈希落库，响应只回 Set-Cookie，正文不回传 token；
// 3. 注册即写入空白个人档案，新账号绝不继承演示数据。
import { randomBytes } from 'node:crypto';
import { AuthError } from './errors.js';
import { hashPassword, verifyPassword, validatePassword } from './password.js';
import { generateSessionToken, hashSessionToken, SESSION_TTL_MS } from './security.js';
import { createRateLimiter } from './rateLimit.js';
import { normalizeNickname, normalizeUsername } from './validation.js';
import { createBlankCandidate, createUserStore } from './userStore.js';

export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
export const LOGIN_MAX_PER_USER = 10;
export const LOGIN_MAX_PER_IP = 50;
export const REGISTER_WINDOW_MS = 60 * 60 * 1000;
export const REGISTER_MAX_PER_IP = 5;

function newUserId(randomBytesImpl) {
  return `U-${randomBytesImpl(16).toString('hex')}`;
}

function newSessionId(randomBytesImpl) {
  return `S-${randomBytesImpl(16).toString('hex')}`;
}

/**
 * @param {object} opts
 * @param {import('node:sqlite').DatabaseSync} opts.db
 * @param {() => number} opts.clock 毫秒时钟（限流窗口）
 * @param {() => string} opts.isoNow ISO 时钟（落库时间）
 * @param {() => Buffer} [opts.randomBytesImpl]
 * @param {number} [opts.sessionTtlMs]
 */
export async function createAuthService({
  db,
  clock,
  isoNow,
  randomBytesImpl = randomBytes,
  sessionTtlMs = SESSION_TTL_MS,
}) {
  const users = createUserStore({ db, isoNow });
  const loginByUser = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_PER_USER, now: clock });
  const loginByIp = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_PER_IP, now: clock });
  const registerByIp = createRateLimiter({ windowMs: REGISTER_WINDOW_MS, max: REGISTER_MAX_PER_IP, now: clock });

  // 固定的假哈希：用户不存在时也执行一次 scrypt，避免响应时间泄露账号是否存在
  const dummyRecord = await hashPassword('evidpath-dummy-password', { randomBytesImpl });

  function createSessionFor(user, userAgent = null) {
    const token = generateSessionToken(randomBytesImpl);
    const nowMs = clock();
    const createdAt = isoNow();
    const expiresAt = new Date(nowMs + sessionTtlMs).toISOString();
    users.createSession({
      id: newSessionId(randomBytesImpl),
      userId: user.id,
      tokenHash: hashSessionToken(token),
      createdAt,
      expiresAt,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 300) : null,
    });
    return { token, expiresAt };
  }

  function checkRateLimit(limiter, key, message) {
    const result = limiter.hit(key);
    if (!result.allowed) {
      const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
      throw new AuthError('rate_limited', `${message}，请 ${seconds} 秒后再试`, 429);
    }
  }

  async function register({ username: rawUsername, password, nickname: rawNickname, ip, userAgent }) {
    const username = normalizeUsername(rawUsername);
    const passwordCheck = validatePassword(password);
    if (!passwordCheck.ok) throw new AuthError('invalid_password', passwordCheck.message);
    const nickname = normalizeNickname(rawNickname, username);

    checkRateLimit(registerByIp, `register:${ip ?? 'unknown'}`, '注册过于频繁');

    const existing = users.findByUsername(username);
    if (existing) {
      throw new AuthError('username_taken', '该用户名已被注册，请换一个', 409);
    }

    const passwordRecord = await hashPassword(password, { randomBytesImpl });
    const user = users.createUser({
      id: newUserId(randomBytesImpl),
      username,
      nickname,
      passwordRecord,
    });
    // 注册事务之外写空白档案：失败时账号仍可登录，档案读取会自动回落空白档案
    users.writeProfile(user.id, createBlankCandidate(user.id));
    users.removeExpiredSessions();
    const { token } = createSessionFor(user, userAgent);
    return { user, token };
  }

  async function login({ username: rawUsername, password, ip, userAgent }) {
    const username = normalizeUsername(rawUsername);
    if (typeof password !== 'string' || password.length === 0) {
      throw new AuthError('invalid_credentials', '用户名或密码不正确', 401);
    }

    checkRateLimit(loginByUser, `login_user:${username.toLowerCase()}`, '登录尝试过多');
    checkRateLimit(loginByIp, `login_ip:${ip ?? 'unknown'}`, '登录尝试过多');

    const record = users.findByUsername(username);
    const matched = record
      ? await verifyPassword(password, record.passwordRecord)
      : await verifyPassword(password, dummyRecord).then(() => false);
    if (!record || !matched) {
      throw new AuthError('invalid_credentials', '用户名或密码不正确', 401);
    }

    loginByUser.reset(`login_user:${username.toLowerCase()}`);
    users.removeExpiredSessions();
    const user = { id: record.id, username: record.username, nickname: record.nickname };
    const { token } = createSessionFor(user, userAgent);
    return { user, token };
  }

  /** 解析 Cookie token：过期会话由 store 删除并返回 null */
  function authenticate(token) {
    if (typeof token !== 'string' || token.length === 0) return null;
    return users.findSession(hashSessionToken(token));
  }

  function logout(token) {
    if (typeof token !== 'string' || token.length === 0) return;
    users.removeSession(hashSessionToken(token));
  }

  return {
    users,
    register,
    login,
    authenticate,
    logout,
    sessionTtlMs,
  };
}
