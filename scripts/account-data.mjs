#!/usr/bin/env node
// S54 账号数据只读查询：默认统计；支持 list-users / list-resumes / list-applications / check。
// 纪律：
// 1. 只读打开数据库（readOnly），参数错误或数据库不存在时绝不创建数据库；
// 2. 不输出密码哈希、session token、简历正文/编辑稿，用户名做脱敏；
// 3. 纯 CLI，无网络、无写操作。
// 用法：
//   EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/account-data.mjs [stats|check]
//   EVIDPATH_DATA_DIR=... node scripts/account-data.mjs list-users
//   EVIDPATH_DATA_DIR=... node scripts/account-data.mjs list-resumes [--user <用户ID或用户名>]
//   EVIDPATH_DATA_DIR=... node scripts/account-data.mjs list-applications [--user <用户ID或用户名>]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DATABASE_FILE_NAME } from '../server/auth/database.js';
import { isInsideRepo } from '../server/auth/config.js';

const COMMANDS = new Set(['stats', 'check', 'list-users', 'list-resumes', 'list-applications']);

function fail(message) {
  console.error(`[account-data] ${message}`);
  process.exit(2);
}

function usage() {
  console.error(
    [
      '用法：EVIDPATH_DATA_DIR=<目录> node scripts/account-data.mjs <命令> [--user <用户ID或用户名>]',
      '命令：stats（默认） / check / list-users / list-resumes / list-applications',
    ].join('\n'),
  );
}

/** 脱敏用户名：保留首尾字符，中间固定 ***（短用户名只留首字符） */
export function maskUsername(username) {
  if (typeof username !== 'string' || username.length === 0) return '***';
  if (username.length <= 2) return `${username[0]}*`;
  return `${username[0]}***${username[username.length - 1]}`;
}

/** 脱敏昵称：只留首字符，避免昵称本身是真实姓名 */
export function maskNickname(nickname) {
  if (typeof nickname !== 'string' || nickname.length === 0) return '***';
  return `${nickname[0]}***`;
}

function parseArgs(argv) {
  const args = { command: 'stats', user: null };
  if (argv.length > 0) {
    if (!COMMANDS.has(argv[0])) fail(`未知命令：${argv[0]}`);
    args.command = argv[0];
  }
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--user') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) fail('--user 需要一个用户 ID 或用户名');
      args.user = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    } else {
      fail(`未知参数：${arg}`);
    }
  }
  if (args.user && !args.command.startsWith('list-')) {
    fail('--user 只适用于 list-resumes / list-applications');
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const dataDir = process.env.EVIDPATH_DATA_DIR?.trim();
if (!dataDir) fail('请先设置 EVIDPATH_DATA_DIR 为账号数据根目录');
if (isInsideRepo(dataDir)) fail('EVIDPATH_DATA_DIR 不能位于代码仓库内');
const dbPath = path.join(path.resolve(dataDir), DATABASE_FILE_NAME);
if (!fs.existsSync(dbPath)) {
  fail(`数据库不存在（未创建任何文件）：${dbPath}`);
}

const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');
let db;
try {
  db = new DatabaseSync(dbPath, { readOnly: true });
} catch (err) {
  fail(`无法只读打开数据库：${err instanceof Error ? err.message : String(err)}`);
}

function resolveUser(selector) {
  if (!selector) return null;
  const row =
    db
      .prepare('SELECT id, username, nickname FROM users WHERE id = ? OR username_lower = ?')
      .get(selector, selector.toLowerCase()) ?? null;
  if (!row) fail(`用户不存在：${selector}`);
  return row;
}

function printCounts(label, rows) {
  console.log(`[account-data] ${label}`);
  for (const [table, count] of Object.entries(rows)) {
    console.log(`  ${table}: ${count}`);
  }
}

try {
  if (args.command === 'stats') {
    const tables = ['users', 'sessions', 'candidate_profiles', 'resume_versions', 'applications'];
    const counts = {};
    for (const table of tables) {
      counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()?.count ?? 0;
    }
    printCounts('统计（只读）', counts);
    const version = db.prepare('PRAGMA user_version').get();
    console.log(`  schema_version: ${version?.user_version ?? 0}`);
  } else if (args.command === 'check') {
    const integrity = db.prepare('PRAGMA integrity_check').get();
    const text = integrity?.integrity_check ?? Object.values(integrity ?? {})[0] ?? '';
    console.log(`[account-data] integrity_check: ${text}`);
    const foreignKeys = db.prepare('PRAGMA foreign_key_check').all();
    console.log(`[account-data] foreign_key_check: ${foreignKeys.length === 0 ? 'ok' : `${foreignKeys.length} 条问题`}`);
    let totalSize = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${dbPath}${suffix}`;
      if (!fs.existsSync(file)) continue;
      const stat = fs.statSync(file);
      totalSize += stat.size;
      console.log(`[account-data] ${path.basename(file)}: ${stat.size} 字节，权限 ${(stat.mode & 0o777).toString(8)}`);
    }
    console.log(`[account-data] 数据库文件合计: ${totalSize} 字节`);
    if (text !== 'ok') process.exitCode = 1;
  } else if (args.command === 'list-users') {
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.nickname, u.created_at,
                (SELECT COUNT(*) FROM resume_versions r WHERE r.user_id = u.id) AS resume_count,
                (SELECT COUNT(*) FROM applications a WHERE a.user_id = u.id) AS application_count
         FROM users u ORDER BY u.created_at ASC`,
      )
      .all();
    console.log(`[account-data] 用户 ${rows.length} 个（用户名脱敏）`);
    for (const row of rows) {
      console.log(
        `  ${row.id}  ${maskUsername(row.username)}  昵称=${maskNickname(row.nickname)}  简历=${row.resume_count}  投递=${row.application_count}  注册=${row.created_at}`,
      );
    }
  } else if (args.command === 'list-resumes') {
    const user = resolveUser(args.user);
    const rows = user
      ? db
          .prepare(
            `SELECT id, user_id, name, original_filename, file_size, sha256, is_default, created_at
             FROM resume_versions WHERE user_id = ? ORDER BY created_at DESC`,
          )
          .all(user.id)
      : db
          .prepare(
            `SELECT id, user_id, name, original_filename, file_size, sha256, is_default, created_at
             FROM resume_versions ORDER BY created_at DESC`,
          )
          .all();
    console.log(`[account-data] 简历版本 ${rows.length} 条（不输出解析/编辑正文）`);
    for (const row of rows) {
      console.log(
        `  ${row.id}  user=${row.user_id}  ${row.name}  原文件=${row.original_filename}  ${row.file_size}B  默认=${row.is_default ? '是' : '否'}  sha256=${row.sha256.slice(0, 12)}…  创建=${row.created_at}`,
      );
    }
  } else if (args.command === 'list-applications') {
    const user = resolveUser(args.user);
    const rows = user
      ? db
          .prepare(
            `SELECT id, user_id, job_id, job_title, job_company, status, updated_at, resume_version_name
             FROM applications WHERE user_id = ? ORDER BY updated_at DESC`,
          )
          .all(user.id)
      : db
          .prepare(
            `SELECT id, user_id, job_id, job_title, job_company, status, updated_at, resume_version_name
             FROM applications ORDER BY updated_at DESC`,
          )
          .all();
    console.log(`[account-data] 投递记录 ${rows.length} 条`);
    for (const row of rows) {
      console.log(
        `  ${row.id}  user=${row.user_id}  ${row.job_id}  ${row.job_title ?? '（岗位已下架，使用快照）'}  ${row.job_company ?? ''}  状态=${row.status}  简历版本=${row.resume_version_name ?? '（未关联）'}  更新=${row.updated_at}`,
      );
    }
  }
} finally {
  db.close();
}
