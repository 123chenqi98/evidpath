// S54 密码哈希：scrypt + 每用户随机盐，异步计算，绝不存明文。
// 纪律：参数随哈希一起落库，未来升级参数不影响旧密码校验；比较使用 timingSafeEqual。
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

export const SCRYPT_PARAMS = Object.freeze({
  N: 16384,
  r: 8,
  p: 1,
  keylen: 32,
  maxmem: 64 * 1024 * 1024,
});

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

function scryptAsync(password, salt, params) {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      params.keylen,
      { N: params.N, r: params.r, p: params.p, maxmem: params.maxmem },
      (err, derivedKey) => (err ? reject(err) : resolve(derivedKey)),
    );
  });
}

function normalizeParams(input) {
  const params = input && typeof input === 'object' ? input : {};
  return {
    N: Number.isInteger(params.N) ? params.N : SCRYPT_PARAMS.N,
    r: Number.isInteger(params.r) ? params.r : SCRYPT_PARAMS.r,
    p: Number.isInteger(params.p) ? params.p : SCRYPT_PARAMS.p,
    keylen: Number.isInteger(params.keylen) ? params.keylen : SCRYPT_PARAMS.keylen,
    maxmem: SCRYPT_PARAMS.maxmem,
  };
}

/**
 * 生成密码记录：algorithm/params/salt/hash 四段全部落库。
 * salt 为 16 字节随机值，hash 为 base64；任何字段都不含明文。
 */
export async function hashPassword(password, { randomBytesImpl = randomBytes } = {}) {
  const salt = randomBytesImpl(16);
  const hash = await scryptAsync(password, salt, SCRYPT_PARAMS);
  return {
    algorithm: 'scrypt',
    params: { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p, keylen: SCRYPT_PARAMS.keylen },
    salt: salt.toString('base64'),
    hash: hash.toString('base64'),
  };
}

/**
 * 校验密码：任何字段解析失败都返回 false，绝不抛错（避免把存储损坏升级为 500）。
 * timingSafeEqual 要求等长，长度不同直接判否。
 */
export async function verifyPassword(password, record) {
  try {
    if (!record || record.algorithm !== 'scrypt') return false;
    if (typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
    const salt = Buffer.from(record.salt, 'base64');
    const expected = Buffer.from(record.hash, 'base64');
    if (salt.length === 0 || expected.length === 0) return false;
    const actual = await scryptAsync(password, salt, normalizeParams(record.params));
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** 密码长度上下限：过短易猜、过长会拖慢 scrypt；两端都给出明确中文提示 */
export function validatePassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    return { ok: false, message: '请输入密码' };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, message: `密码至少 ${PASSWORD_MIN_LENGTH} 位` };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, message: `密码不能超过 ${PASSWORD_MAX_LENGTH} 位` };
  }
  return { ok: true, message: '' };
}
