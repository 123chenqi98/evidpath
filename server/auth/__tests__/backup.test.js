// S54 在线备份与只读脚本：备份可恢复、一致性校验通过、参数错误不创建数据库。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openAuthDatabase } from '../database.js';
import { hashPassword } from '../password.js';
import { createUserStore, createBlankCandidate } from '../userStore.js';
import { createResumeStore } from '../resumeStore.js';
import { createUserApplicationStore } from '../applicationStore.js';
import { backupAccountDatabase } from '../backup.js';
import { loadNodeSqlite } from '../database.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const PDF = Buffer.from('%PDF-1.4\n% backup test\n%%EOF\n', 'utf8');

describe('S54 在线备份与只读运维脚本', () => {
  let root;
  let dataDir;
  let db;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'evidpath-auth-backup-'));
    dataDir = path.join(root, 'data');
  });

  afterEach(() => {
    try {
      db?.close();
    } catch {
      // 已关闭时忽略
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  async function seed() {
    ({ db } = await openAuthDatabase({ dataDir }));
    const isoNow = () => '2026-12-14T00:00:00.000Z';
    const users = createUserStore({ db, isoNow });
    const user = users.createUser({
      id: `U-${'d'.repeat(32)}`,
      username: 'backup_user',
      nickname: '备份用户',
      passwordRecord: await hashPassword('password123'),
    });
    users.writeProfile(user.id, { ...createBlankCandidate(user.id), name: '备份用户' });
    const resumes = createResumeStore({ db, isoNow });
    const version = resumes.createVersion({
      userId: user.id,
      name: '备份简历',
      originalFilename: 'backup.pdf',
      buffer: PDF,
      parsed: { basic: { name: '备份用户' }, skills: [], experiences: [] },
      edited: { version: 1, sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: '备份用户' }] },
    });
    const apps = createUserApplicationStore({ db, isoNow });
    apps.createApplication({
      userId: user.id,
      jobId: 'JOB-001',
      jobSnapshot: { title: '数据分析校招生' },
      resumeVersion: { id: version.id, name: version.name },
    });
    return { user, version };
  }

  it('在线备份：integrity_check=ok、行数一致、备份内原件哈希与源一致', async () => {
    const { user, version } = await seed();
    const outDir = path.join(root, 'backups');
    const result = await backupAccountDatabase({ dataDir, outDir, now: new Date('2026-12-14T01:02:03') });

    expect(result.fileName).toBe('evidpath-20261214-010203.sqlite');
    expect(result.integrity).toBe('ok');
    expect(result.counts.users).toBe(1);
    expect(result.counts.resume_versions).toBe(1);
    expect(result.counts.applications).toBe(1);
    expect(result.size).toBeGreaterThan(0);
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.statSync(result.path).mode & 0o777).toBe(0o600);

    const sqlite = await loadNodeSqlite();
    const backupDb = new sqlite.DatabaseSync(result.path, { readOnly: true });
    try {
      const row = backupDb
        .prepare('SELECT sha256, original_blob FROM resume_versions WHERE user_id = ?')
        .get(user.id);
      expect(row.sha256).toBe(version.sha256);
      expect(Buffer.from(row.original_blob).equals(PDF)).toBe(true);
      const app = backupDb.prepare('SELECT status, resume_version_name FROM applications').get();
      expect(app.status).toBe('待投递');
      expect(app.resume_version_name).toBe('备份简历');
    } finally {
      backupDb.close();
    }
  });

  it('并发写入下备份仍一致：读快照取行数与 backup 同一时间点，不误删有效备份', async () => {
    const { user } = await seed();
    const seedCount = 3000;
    const insertSeed = db.prepare(`
      INSERT INTO applications (id, user_id, job_id, status, note, created_at, updated_at)
      VALUES (?, ?, ?, '待投递', '', '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')
    `);
    db.exec('BEGIN');
    for (let index = 0; index < seedCount; index += 1) {
      insertSeed.run(`BULK-${String(index).padStart(5, '0')}`, user.id, `JOB-BULK-${index}`);
    }
    db.exec('COMMIT');

    const sqlite = await loadNodeSqlite();
    const writer = new sqlite.DatabaseSync(path.join(dataDir, 'evidpath.sqlite'));
    writer.exec('PRAGMA busy_timeout = 5000;');
    let counter = 0;
    let writing = true;
    const timer = setInterval(() => {
      if (!writing) return;
      try {
        writer.exec('BEGIN IMMEDIATE');
        writer
          .prepare(`
            INSERT INTO applications (id, user_id, job_id, status, note, created_at, updated_at)
            VALUES (?, ?, ?, '待投递', '', '2026-12-14T00:00:00.000Z', '2026-12-14T00:00:00.000Z')
          `)
          .run(`CONCURRENT-${counter}`, user.id, `JOB-CONCURRENT-${counter}`);
        counter += 1;
        writer.exec('COMMIT');
      } catch {
        try {
          writer.exec('ROLLBACK');
        } catch {
          // 忽略回滚失败
        }
      }
    }, 1);

    let result;
    try {
      result = await backupAccountDatabase({
        dataDir,
        outDir: path.join(root, 'concurrent-backups'),
        now: new Date('2026-12-14T02:00:00'),
      });
    } finally {
      writing = false;
      clearInterval(timer);
      writer.close();
    }

    expect(result.integrity).toBe('ok');
    expect(fs.existsSync(result.path)).toBe(true);
    // 快照之后仍可能有并发写入落库，但备份自身行数必须与 integrity 校验一致且不少于种子集合
    expect(result.counts.applications).toBeGreaterThanOrEqual(seedCount + 1);

    const backupDb = new sqlite.DatabaseSync(result.path, { readOnly: true });
    try {
      const count = backupDb.prepare('SELECT COUNT(*) AS count FROM applications').get().count;
      expect(count).toBe(result.counts.applications);
      expect(backupDb.prepare('PRAGMA integrity_check').get().integrity_check).toBe('ok');
    } finally {
      backupDb.close();
    }
    expect(counter).toBeGreaterThan(0);
  }, 30000);

  it('数据库不存在时不创建任何文件', async () => {
    const missingDir = path.join(root, 'missing');
    await expect(backupAccountDatabase({ dataDir: missingDir })).rejects.toThrow(/数据库不存在/);
    expect(fs.existsSync(path.join(missingDir, 'evidpath.sqlite'))).toBe(false);
  });

  it('account-data 参数错误或数据库缺失时退出码非 0，且绝不创建数据库', () => {
    const missingDir = path.join(root, 'no-db');
    const env = { ...process.env, EVIDPATH_DATA_DIR: missingDir };

    const missing = spawnSync(process.execPath, ['scripts/account-data.mjs'], {
      cwd: REPO_ROOT,
      env,
      encoding: 'utf8',
    });
    expect(missing.status).not.toBe(0);
    expect(fs.existsSync(path.join(missingDir, 'evidpath.sqlite'))).toBe(false);

    const badArg = spawnSync(process.execPath, ['scripts/account-data.mjs', 'drop-all'], {
      cwd: REPO_ROOT,
      env,
      encoding: 'utf8',
    });
    expect(badArg.status).not.toBe(0);
    expect(fs.existsSync(path.join(missingDir, 'evidpath.sqlite'))).toBe(false);
  });

  it('account-data 只读统计与 check 可用，输出不含密码哈希与 token', async () => {
    const { user } = await seed();
    db.close();
    db = null;

    const env = { ...process.env, EVIDPATH_DATA_DIR: dataDir };
    const stats = spawnSync(process.execPath, ['scripts/account-data.mjs', 'list-users'], {
      cwd: REPO_ROOT,
      env,
      encoding: 'utf8',
    });
    expect(stats.status).toBe(0);
    expect(stats.stdout).toContain(user.id);
    expect(stats.stdout).not.toContain('password');
    expect(stats.stdout).not.toMatch(/scrypt/i);
    expect(stats.stdout).toContain('b***r');

    const check = spawnSync(process.execPath, ['scripts/account-data.mjs', 'check'], {
      cwd: REPO_ROOT,
      env,
      encoding: 'utf8',
    });
    expect(check.status).toBe(0);
    expect(check.stdout).toContain('integrity_check: ok');
  });
});
