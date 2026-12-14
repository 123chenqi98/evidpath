// S54 SQLite 持久化：仅在 EVIDPATH_AUTH_ENABLED=1 时被动态导入 node:sqlite。
// 纪律：
// 1. 数据库固定命名为 evidpath.sqlite，目录 0700、数据库/备份 0600；
// 2. 启动即建表并开启 WAL + 外键 + busy_timeout，进程重启数据仍在；
// 3. 本模块不在顶层 import node:sqlite —— 旧 Node 20 未开启功能时不会加载到这里。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export const DATABASE_FILE_NAME = 'evidpath.sqlite';
export const SCHEMA_VERSION = 1;

const nodeRequire = createRequire(import.meta.url);

/**
 * 通过 createRequire 加载 Node 24 内置 SQLite：同步、惰性，旧 Node 20 未开启功能时不会执行。
 * 不使用动态 import 字面量，避开旧版 Vite/Vitest 不认识 node:sqlite 内置模块的预解析问题。
 */
export async function loadNodeSqlite() {
  return nodeRequire('node:sqlite');
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  nickname TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_params TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS candidate_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  profile_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resume_versions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  original_blob BLOB NOT NULL,
  parsed_json TEXT NOT NULL,
  edited_json TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resume_user_created ON resume_versions(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_resume_default ON resume_versions(user_id) WHERE is_default = 1;

CREATE TABLE IF NOT EXISTS applications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  job_title TEXT,
  job_company TEXT,
  job_city TEXT,
  job_apply_url TEXT,
  job_source TEXT,
  status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  applied_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resume_version_id TEXT,
  resume_version_name TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_user_updated ON applications(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_user_job ON applications(user_id, job_id);
`;

function chmodSafe(filePath, mode) {
  try {
    fs.chmodSync(filePath, mode);
  } catch {
    // 非 POSIX 文件系统或权限不足时不阻塞启动；部署文档要求用专用系统用户运行
  }
}

/**
 * 打开数据库并完成建表/权限设置。
 * @param {{dataDir: string}} opts
 */
export async function openAuthDatabase({ dataDir }) {
  if (typeof dataDir !== 'string' || dataDir.length === 0) {
    throw new Error('openAuthDatabase 缺少 dataDir');
  }
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  chmodSafe(dataDir, 0o700);

  const dbPath = path.join(dataDir, DATABASE_FILE_NAME);
  const existed = fs.existsSync(dbPath);
  // node:sqlite 延迟到此处动态导入：功能未开启的旧 Node 20 部署不会执行到本行
  const sqlite = await loadNodeSqlite();
  const db = new sqlite.DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(SCHEMA_SQL);
  const current = db.prepare('PRAGMA user_version').get();
  if ((current?.user_version ?? 0) < SCHEMA_VERSION) {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  }

  chmodSafe(dbPath, 0o600);
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(`${dbPath}${suffix}`)) chmodSafe(`${dbPath}${suffix}`, 0o600);
  }

  return { db, dbPath, existed, sqlite };
}

/** 统一事务包装：异常一律回滚后原样抛出 */
export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 回滚失败不掩盖原始异常
    }
    throw err;
  }
}
