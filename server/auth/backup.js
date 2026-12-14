// S54 在线备份：使用 SQLite backup API（而非 cp 活跃 WAL 文件），并做完整性校验。
// 纪律：
// 1. 备份目录默认 <EVIDPATH_DATA_DIR>/backups，必须在 Web 根与代码仓库之外；
// 2. 备份文件 0600、目录 0700；输出只含文件名/大小/校验值/计数，不含任何密钥与简历正文；
// 3. 校验 integrity_check 后逐表比对行数，失败即删除半成品并抛错。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DATABASE_FILE_NAME, loadNodeSqlite } from './database.js';

function pad(value) {
  return String(value).padStart(2, '0');
}

/** 备份文件名时间戳：YYYYMMDD-HHmmss（本地时区由调用方时钟决定） */
export function backupFileName(date = new Date()) {
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `evidpath-${stamp}.sqlite`;
}

function chmodSafe(filePath, mode) {
  try {
    fs.chmodSync(filePath, mode);
  } catch {
    // 权限设置失败不掩盖备份结果；部署文档要求目录本身只对服务账号可读
  }
}

function tableCounts(db) {
  const counts = {};
  for (const table of ['users', 'sessions', 'candidate_profiles', 'resume_versions', 'applications']) {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
    counts[table] = row?.count ?? 0;
  }
  return counts;
}

/**
 * 执行一次在线备份并验证。
 * @param {object} opts
 * @param {string} opts.dataDir EVIDPATH_DATA_DIR
 * @param {string} [opts.outDir] 备份目录，默认 <dataDir>/backups
 * @param {Date} [opts.now] 文件名时钟（测试注入固定值）
 */
export async function backupAccountDatabase({ dataDir, outDir, now = new Date() }) {
  const sourcePath = path.join(dataDir, DATABASE_FILE_NAME);
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`数据库不存在，未执行备份：${sourcePath}`);
  }
  const targetDir = outDir ? path.resolve(outDir) : path.join(dataDir, 'backups');
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
  chmodSafe(targetDir, 0o700);

  const fileName = backupFileName(now);
  const targetPath = path.join(targetDir, fileName);
  if (fs.existsSync(targetPath)) {
    throw new Error(`备份文件已存在，拒绝覆盖：${targetPath}`);
  }

  const sqlite = await loadNodeSqlite();
  const source = new sqlite.DatabaseSync(sourcePath, { readOnly: true });
  let sourceCounts;
  try {
    // 在同一读事务里「取行数 + 执行 backup」：WAL 下并发写入不会让备份与校验计数分属两个时间点，
    // 避免把并发写入误判为「行数不一致」而删掉有效备份。
    source.exec('BEGIN');
    try {
      sourceCounts = tableCounts(source);
      await sqlite.backup(source, targetPath);
      source.exec('COMMIT');
    } catch (err) {
      try {
        source.exec('ROLLBACK');
      } catch {
        // 回滚失败不掩盖原始异常
      }
      try {
        fs.rmSync(targetPath, { force: true });
      } catch {
        // 清理失败不掩盖原始异常
      }
      throw err;
    }
  } finally {
    source.close();
  }
  chmodSafe(targetPath, 0o600);

  let verification;
  try {
    const backupDb = new sqlite.DatabaseSync(targetPath, { readOnly: true });
    try {
      const integrity = backupDb.prepare('PRAGMA integrity_check').get();
      const integrityText = integrity?.integrity_check ?? Object.values(integrity ?? {})[0] ?? '';
      const counts = tableCounts(backupDb);
      verification = { integrity: integrityText, counts };
    } finally {
      backupDb.close();
    }
  } catch (err) {
    try {
      fs.rmSync(targetPath, { force: true });
    } catch {
      // 删除失败不掩盖原始错误
    }
    throw err;
  }

  if (verification.integrity !== 'ok') {
    fs.rmSync(targetPath, { force: true });
    throw new Error(`备份完整性校验失败：${verification.integrity}`);
  }
  for (const [table, count] of Object.entries(sourceCounts)) {
    if (verification.counts[table] !== count) {
      fs.rmSync(targetPath, { force: true });
      throw new Error(`备份行数不一致：${table} 期望 ${count}，实际 ${verification.counts[table]}`);
    }
  }

  const buffer = fs.readFileSync(targetPath);
  return {
    fileName,
    path: targetPath,
    size: buffer.length,
    sha256: createHash('sha256').update(buffer).digest('hex'),
    integrity: verification.integrity,
    counts: verification.counts,
  };
}
