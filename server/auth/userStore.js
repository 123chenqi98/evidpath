// S54 用户 / 会话 / 求职档案的 SQLite 读写。
// 纪律：
// 1. 所有按用户读写的 SQL 都带 user_id 条件，参数全部绑定，杜绝拼接；
// 2. 用户 id 由服务端随机生成（U- + 32 hex），日志与响应只暴露公开字段；
// 3. 新账号求职档案为空档案（姓名空、方向空、经历空），绝不复制演示候选人李明。
import { AuthError } from './errors.js';

/** 新账号的空白求职档案：id 与账号绑定，字段形状与 Candidate 完全一致 */
export function createBlankCandidate(userId) {
  return {
    id: userId,
    name: '',
    targetDirections: [],
    preferredCities: [],
    education: '本科',
    cohort: '',
    skills: [],
    experiences: [],
    source: { isFictional: false, label: '账号个人档案' },
  };
}

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    nickname: row.nickname,
  };
}

function toSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

/**
 * @param {object} opts
 * @param {import('node:sqlite').DatabaseSync} opts.db
 * @param {() => string} opts.isoNow
 */
export function createUserStore({ db, isoNow }) {
  const insertUser = db.prepare(`
    INSERT INTO users (id, username, username_lower, nickname, password_hash, password_salt,
                       password_params, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectByLower = db.prepare('SELECT * FROM users WHERE username_lower = ?');
  const selectById = db.prepare('SELECT * FROM users WHERE id = ?');
  const insertSession = db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, user_agent)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const selectSession = db.prepare(`
    SELECT s.*, u.id AS u_id, u.username, u.nickname
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpired = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const selectProfile = db.prepare('SELECT * FROM candidate_profiles WHERE user_id = ?');
  const upsertProfile = db.prepare(`
    INSERT INTO candidate_profiles (user_id, profile_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET profile_json = excluded.profile_json,
                                       updated_at = excluded.updated_at
  `);

  function createUser({ id, username, nickname, passwordRecord }) {
    const timestamp = isoNow();
    try {
      insertUser.run(
        id,
        username,
        username.toLowerCase(),
        nickname,
        passwordRecord.hash,
        passwordRecord.salt,
        JSON.stringify(passwordRecord.params),
        timestamp,
        timestamp,
      );
    } catch (err) {
      if (/UNIQUE constraint failed/i.test(String(err?.message ?? ''))) {
        throw new AuthError('username_taken', '该用户名已被注册，请换一个', 409);
      }
      throw err;
    }
    return { id, username, nickname };
  }

  function findByUsername(username) {
    const row = selectByLower.get(String(username).toLowerCase());
    if (!row) return null;
    return {
      ...toPublicUser(row),
      passwordRecord: {
        algorithm: 'scrypt',
        params: parseJson(row.password_params, {}),
        salt: row.password_salt,
        hash: row.password_hash,
      },
    };
  }

  function findById(id) {
    return toPublicUser(selectById.get(id));
  }

  function createSession({ id, userId, tokenHash, createdAt, expiresAt, userAgent = null }) {
    insertSession.run(id, userId, tokenHash, createdAt, expiresAt, userAgent);
    return { id, userId, tokenHash, createdAt, expiresAt };
  }

  /** 按 token 哈希取会话与用户；过期会话直接删除并返回 null */
  function findSession(tokenHash) {
    const row = selectSession.get(tokenHash);
    if (!row) return null;
    const session = toSession(row);
    if (session.expiresAt <= isoNow()) {
      deleteSession.run(tokenHash);
      return null;
    }
    return {
      session,
      user: { id: row.u_id, username: row.username, nickname: row.nickname },
    };
  }

  function removeSession(tokenHash) {
    deleteSession.run(tokenHash);
  }

  function removeExpiredSessions() {
    deleteExpired.run(isoNow());
  }

  /** 档案读取：结构损坏时返回空档案，绝不让坏 JSON 冒泡成 500 */
  function readProfile(userId) {
    const row = selectProfile.get(userId);
    if (!row) {
      return { candidate: null, updatedAt: null };
    }
    const parsed = parseJson(row.profile_json, null);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { candidate: null, updatedAt: row.updated_at };
    }
    return { candidate: parsed, updatedAt: row.updated_at };
  }

  function writeProfile(userId, candidate) {
    const timestamp = isoNow();
    upsertProfile.run(userId, JSON.stringify(candidate), timestamp);
    return { candidate, updatedAt: timestamp };
  }

  return {
    createUser,
    findByUsername,
    findById,
    createSession,
    findSession,
    removeSession,
    removeExpiredSessions,
    readProfile,
    writeProfile,
    toPublicUser,
  };
}

export { toPublicUser };
