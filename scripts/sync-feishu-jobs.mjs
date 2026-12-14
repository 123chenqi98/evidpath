import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyFeishuRecruitment } from '../server/jobs/feishuRecruitment.js';

const coordinates = ['RgK2bYNPCabr9Isj8cNcptEWnRc', 'tblcs3ATUEw8w9jh', 'vewJZUVWhM'];
const fields = {
  company: 'fld8xiue7N', job_title: 'fldSU3OSg4', recruit_type: 'fldzdJhzko',
  apply_url: 'fld2yTkKKZ', announcement_url: 'fldXPfFeq1', city: 'fld4WwSymg',
  degree: 'fldmUhOibV', target: 'fldCRBHhUM', industry: 'fldv3dz1G6',
  company_nature: 'fldgNvA2Uo', updated_at: 'fldrL56wFJ', deadline: 'fldEBnMBnh',
};
const target = fileURLToPath(new URL('../data/feishu-jobs.local.json', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'evidpath-feishu-'));
const pending = `${target}.${process.pid}.tmp`;
const seen = new Set();
const items = [];
const stats = { sourceRows: 0, excludedType: 0, excludedMissing: 0, excludedNoLink: 0 };
let rev;

function httpLink(value) {
  if (typeof value !== 'string') return '';
  const candidates = [...value.matchAll(/\]\((https?:\/\/[^\s]+?)\)/gi)].map((m) => m[1]);
  if (!candidates.length) candidates.push(value.trim());
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch {}
  }
  return '';
}

try {
  for (let offset = 0;;) {
    const file = `jobs-${offset}.ndjson`;
    const summary = JSON.parse(execFileSync('lark-cli', [
      'base', '+record-list', '--as', 'user', '--base-token', coordinates[0],
      '--table-id', coordinates[1], '--view-id', coordinates[2],
      ...Object.values(fields).flatMap((id) => ['--field-id', id]),
      '--offset', String(offset), '--limit', '2000', '--format', 'ndjson', '--output', file,
    ], { cwd: temp, encoding: 'utf8', timeout: 60000 }));
    const manifest = JSON.parse(readFileSync(join(temp, file.replace('.ndjson', '.manifest.json')), 'utf8'));
    if (manifest.query_context?.record_scope !== 'view_filtered_records' ||
        manifest.base_token !== coordinates[0] || manifest.table_id !== coordinates[1] ||
        !Number.isInteger(manifest.rev) || (rev != null && manifest.rev !== rev)) {
      throw new Error('飞书视图范围或修订号变化；旧快照保留，请重新同步。');
    }
    rev = manifest.rev;
    const keys = Object.fromEntries(Object.entries(manifest.columns).map(([name, column]) => [column.field_id, name]));
    if (Object.values(fields).some((id) => !keys[id])) throw new Error('飞书返回字段不完整。');
    const lines = readFileSync(join(temp, file), 'utf8').split('\n').filter(Boolean);
    if (lines.length !== manifest.records_count || lines.length !== summary.records_count) throw new Error('本页行数不一致。');
    for (const line of lines) {
      const row = JSON.parse(line);
      const id = row.record_id;
      if (!id || seen.has(id)) throw new Error('发现空或重复记录 ID；旧快照保留。');
      seen.add(id);
      stats.sourceRows++;
      const value = (name) => row[keys[fields[name]]];
      const types = value('recruit_type');
      const type = classifyFeishuRecruitment(types);
      if (!type) {
        stats.excludedType++;
        continue;
      }
      const item = { record_id: id };
      for (const name of Object.keys(fields)) {
        const raw = value(name);
        item[name] = Array.isArray(raw) ? raw.join('、') : typeof raw === 'string' ? raw.trim() : '';
      }
      if (!item.company || !item.job_title) {
        stats.excludedMissing++;
        continue;
      }
      item.apply_url = httpLink(item.apply_url);
      item.announcement_url = httpLink(item.announcement_url);
      if (!item.apply_url && !type.includes('实习')) {
        stats.excludedNoLink++;
        continue;
      }
      items.push(item);
    }
    console.log(`飞书第 ${offset} 行起：本页 ${lines.length} 行，累计保留 ${items.length} 条，rev=${rev}`);
    if (!manifest.has_more) break;
    if (!Number.isInteger(manifest.next_offset) || manifest.next_offset <= offset) throw new Error('分页游标未前进。');
    offset = manifest.next_offset;
  }
  if (!items.length) throw new Error('没有符合条件的招聘记录，旧快照保留。');
  writeFileSync(pending, JSON.stringify({
    source: '27届网申汇总表', snapshotAt: new Date().toISOString(), rev, stats, items,
  }), { mode: 0o600 });
  renameSync(pending, target);
  console.log(JSON.stringify({ ...stats, imported: items.length, rev, target }, null, 2));
} finally {
  rmSync(temp, { recursive: true, force: true });
  rmSync(pending, { force: true });
}
