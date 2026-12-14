#!/usr/bin/env node
// S54 账号数据在线备份：只读打开活跃数据库 → SQLite backup API → integrity_check。
// 用法：
//   EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/backup-account-data.mjs
//   EVIDPATH_DATA_DIR=/var/lib/evidpath node scripts/backup-account-data.mjs --out /var/backups/evidpath
// 说明：不要直接 cp 活跃的 -wal 数据库；本脚本用备份 API 生成一致性快照。
import path from 'node:path';
import { backupAccountDatabase } from '../server/auth/backup.js';
import { isInsideRepo } from '../server/auth/config.js';

function fail(message) {
  console.error(`[backup-account-data] ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { outDir: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--out') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) fail('--out 需要一个目录参数');
      args.outDir = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('用法: EVIDPATH_DATA_DIR=<dir> node scripts/backup-account-data.mjs [--out <备份目录>]');
      process.exit(0);
    } else {
      fail(`未知参数：${arg}`);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const dataDir = process.env.EVIDPATH_DATA_DIR?.trim();
if (!dataDir) fail('请先设置 EVIDPATH_DATA_DIR 为账号数据根目录');
if (isInsideRepo(dataDir)) fail('EVIDPATH_DATA_DIR 不能位于代码仓库内');
if (args.outDir && isInsideRepo(path.resolve(args.outDir))) {
  fail('备份目录不能位于代码仓库或 Web 根目录内');
}

try {
  const result = await backupAccountDatabase({ dataDir: path.resolve(dataDir), outDir: args.outDir });
  console.log(`[backup-account-data] 备份完成：${result.fileName}`);
  console.log(`  大小：${result.size} 字节`);
  console.log(`  SHA256：${result.sha256}`);
  console.log(`  integrity_check：${result.integrity}`);
  console.log(
    `  行数：users=${result.counts.users} sessions=${result.counts.sessions} profiles=${result.counts.candidate_profiles} resumes=${result.counts.resume_versions} applications=${result.counts.applications}`,
  );
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
}
