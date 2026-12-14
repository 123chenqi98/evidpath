import { readFile } from 'node:fs/promises';
import { fetchRemoteJobs, mapEducation, normalizeRemoteItem } from './aiJobAdapter.js';
import { classifyFeishuRecruitment } from './feishuRecruitment.js';

const snapshotPath = new URL('../../data/feishu-jobs.local.json', import.meta.url);

function isHttpUrl(text) {
  try {
    const url = new URL(text);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function classifyTitle(title) {
  if (/(?:AI|人工智能)[\s·-]*数据分析/i.test(title)) return 'AI 数据分析';
  if (/\bBI\b|商业分析|经营分析|商业智能/i.test(title)) return 'BI 分析';
  if (/数据分析|数据洞察|数据分析师|data analyst/i.test(title)) return '数据分析';
  if (/数据开发|数据研发|数据工程|数仓|数据仓库|大数据开发|data engineer/i.test(title)) return '数据研发';
  return '其他';
}

export function prepareFeishuSnapshot(payload) {
  if (!payload || !Array.isArray(payload.items) || !Number.isInteger(payload.rev) ||
      typeof payload.snapshotAt !== 'string' || !Number.isFinite(Date.parse(payload.snapshotAt))) {
    throw new Error('无效的飞书岗位快照');
  }
  const sourceLabel = '27届网申汇总表';
  const items = [];
  const seen = new Set();
  for (const item of payload.items) {
    const type = typeof item?.recruit_type === 'string'
      ? classifyFeishuRecruitment(item.recruit_type.split('、'))
      : null;
    if (!item || !/^rec[\w-]+$/.test(item.record_id ?? '') || seen.has(item.record_id) ||
        !type ||
        (!type.includes('实习') && !isHttpUrl(item.apply_url))) continue;
    const job = normalizeRemoteItem(item, sourceLabel);
    if (!job) continue;
    seen.add(item.record_id);
    if (type.includes('实习')) job.recruitType = type;
    job.origin.applyUrl = isHttpUrl(item.apply_url) ? item.apply_url : null;
    job.direction = classifyTitle(job.title);
    const degree = typeof item.degree === 'string' ? item.degree.split('、')[0] : '';
    job.educationRequired = /本科|学士|硕士|研究生|博士|大专|专科/.test(degree) ? mapEducation(degree) : '未注明';
    job.origin.announcementUrl = isHttpUrl(item.announcement_url) ? item.announcement_url : null;
    items.push(job);
  }
  if (!items.length) throw new Error('飞书岗位快照为空');
  return { ok: true, sourceLabel, snapshotAt: payload.snapshotAt, hasMore: false, items, catalogMode: 'feishu_snapshot' };
}

/** 本地完整快照优先；没有安装快照时沿用现有岗位中转服务。 */
export async function fetchCatalogJobs(options = {}) {
  try {
    const raw = await readFile(snapshotPath, 'utf8');
    return prepareFeishuSnapshot(JSON.parse(raw));
  } catch (err) {
    if (err?.code === 'ENOENT') return fetchRemoteJobs(options);
    return { ok: false, reason: 'feishu_snapshot_invalid' };
  }
}
