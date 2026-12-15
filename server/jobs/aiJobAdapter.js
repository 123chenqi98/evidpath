// S16 ai-job 适配器：远程条目 → 内部 Job 的纯规范化 + 校招过滤 + 可注入 fetch 的唯一 IO 收口。
// 纪律：规范化/过滤为纯函数（无 IO、无 Date、无 Math.random）；全仓库出站请求仅此模块一处，
// fetchImpl 可注入、AbortSignal 可透传，vitest 全程注入假 fetch、零真实网络。
// 远程基址非密钥：默认常量 + AI_JOB_BASE_URL 环境变量覆盖（D7）。

import { deriveJobProfile } from './jobProfile.js';

export const AI_JOB_BASE_URL =
  (process.env.AI_JOB_BASE_URL && process.env.AI_JOB_BASE_URL.trim()) ||
  'https://ai-job.chenqi2005.xin';
export const AI_JOB_TIMEOUT_MS = 8000;
export const REMOTE_JOB_LIMIT = 40;
export const REMOTE_SOURCE_LABEL = '实习面经看板';

export const AIJOB_DEGRADE_REASONS = {
  timeout: 'aijob_timeout',
  httpError: 'aijob_http_error',
  badPayload: 'aijob_bad_payload',
  unreachable: 'aijob_unreachable',
};

/** jdRawText 固定模板：标签顺序锁定，只收录远程真实存在的非空字段，禁止补写远程没有的内容 */
const JD_SEGMENTS = [
  ['公司', 'company'],
  ['岗位', 'job_title'],
  ['行业', 'industry'],
  ['企业性质', 'company_nature'],
  ['学历要求', 'degree'],
  ['届别要求', 'target'],
  ['工作城市', 'city'],
  ['校招类型', 'recruit_type'],
  ['备注', 'note'],
];

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** D4：远程 id 确定性派生，独立 AJOB- 前缀，与 JOB-00x 命名空间隔离 */
export function toRemoteJobId(recordId) {
  return `AJOB-${asText(recordId)}`;
}

/** D2 校招铁律：recruit_type 含「实习」二字一律剔除，其余（含缺失）留学招通道 */
export function isCampusRecruit(recruitType) {
  return !asText(recruitType).includes('实习');
}

/** degree 原文映射四值学历；无法映射给「本科」兜底并视为低可信，不报错丢弃 */
export function mapEducation(degree) {
  const text = asText(degree);
  if (!text) return '本科';
  if (text.includes('博士')) return '博士';
  if (text.includes('硕士') || text.includes('研究生')) return '硕士';
  if (text.includes('大专') || text.includes('专科')) return '大专';
  if (text.includes('本科') || text.includes('学士')) return '本科';
  return '本科';
}

/** recruit_type 归一到三值校招类型；非四值时归一到「秋招」 */
export function mapRecruitType(recruitType) {
  const text = asText(recruitType);
  if (text.includes('提前批')) return '提前批';
  if (text.includes('春招')) return '春招';
  if (text.includes('秋招')) return '秋招';
  return '秋招';
}

/** 从岗位标题推断四值方向；无法推断时给「数据分析」兜底 */
export function inferDirection(title) {
  const text = asText(title);
  if (/AI|人工智能|大模型|算法|机器学习|深度学习/.test(text)) return 'AI 数据分析';
  if (/BI|商业分析|经营分析/.test(text)) return 'BI 分析';
  if (/研发|开发|数据工程|数仓|数据仓库/.test(text)) return '数据研发';
  if (/数据分析|分析|数据/.test(text)) return '数据分析';
  return '数据分析';
}

/**
 * D3 jdRawText 拼装：仅按固定模板组合远程字段原文，缺字段跳过该片段。
 * 每个纳入片段的值都必须是原始 item 的子串（测试逐条回溯断言），绝不编造职责/技能/风险。
 */
export function buildJdRawText(item) {
  const segments = [];
  for (const [label, key] of JD_SEGMENTS) {
    const value = asText(item?.[key]);
    if (value) segments.push(`${label}：${value}`);
  }
  return segments.join('；');
}

/**
 * 单条远程 item → 内部 Job。公司与岗位均缺失时无法满足最小 JD（jdRawText 会为空），
 * 返回 null 由聚合层计入 invalidDropped，绝不伪造。
 */
export function normalizeRemoteItem(item, sourceLabel = REMOTE_SOURCE_LABEL) {
  const company = asText(item?.company);
  const title = asText(item?.job_title);
  if (!company || !title) return null;

  // S56：五个派生数组改由 jobProfile 从原文关键词确定性派生（无依据即空数组），
  // 不再恒为空；空数组意味着「原文没写」，由引擎按证据不足降级。
  const profile = deriveJobProfile({ ...item, title, city: item?.city });

  return {
    id: toRemoteJobId(item.record_id),
    company,
    title,
    city: asText(item.city) || '未知',
    educationRequired: mapEducation(item.degree),
    cohortRequired: asText(item.target),
    direction: inferDirection(title),
    recruitType: mapRecruitType(item.recruit_type),
    jdRawText: buildJdRawText(item),
    responsibilitySummary: profile.responsibilitySummary,
    requirementSummary: profile.requirementSummary,
    requiredSkills: profile.requiredSkills,
    preferredSkills: profile.preferredSkills,
    riskClues: profile.riskClues,
    source: { isFictional: false, label: sourceLabel },
    origin: {
      kind: 'remote',
      sourceLabel,
      applyUrl: asText(item.apply_url) || null,
      announcementUrl: asText(item.announcement_url) || null,
      deadline: asText(item.deadline) || null,
      // S56 远程岗位原始字段：供岗位池与抽屉直接展示，不另开顶层字段
      industry: asText(item.industry) || null,
      companyNature: asText(item.company_nature) || null,
      note: asText(item.note) || null,
      updatedAt: asText(item.updated_at) || null,
    },
  };
}

/**
 * 纯聚合：校招过滤 → updated_at 倒序（同时间按 record_id 稳定排序）→ 截断 40 → 规范化。
 * 返回规范化 items 与过滤统计（实习剔除/无效丢弃/截断数），全程无 IO 无时钟。
 */
export function normalizeRemoteItems(rawItems, options = {}) {
  const sourceLabel = options.sourceLabel || REMOTE_SOURCE_LABEL;
  const limit = options.limit ?? REMOTE_JOB_LIMIT;
  const list = Array.isArray(rawItems) ? rawItems : [];
  const stats = {
    total: list.length,
    internshipFiltered: 0,
    invalidDropped: 0,
    truncated: 0,
    kept: 0,
  };

  const campusItems = [];
  for (const item of list) {
    if (!isCampusRecruit(item?.recruit_type)) {
      stats.internshipFiltered += 1;
      continue;
    }
    campusItems.push(item);
  }

  campusItems.sort((a, b) => {
    const byDate = asText(b.updated_at).localeCompare(asText(a.updated_at));
    if (byDate !== 0) return byDate;
    return asText(a.record_id).localeCompare(asText(b.record_id));
  });

  const page = campusItems.slice(0, limit);
  stats.truncated = Math.max(0, campusItems.length - page.length);

  const items = [];
  for (const item of page) {
    const normalized = normalizeRemoteItem(item, sourceLabel);
    if (!normalized) {
      stats.invalidDropped += 1;
      continue;
    }
    items.push(normalized);
  }
  stats.kept = items.length;
  return { items, stats };
}

/**
 * 唯一 IO 函数：拉取 ai-job 第一页并规范化。任何失败都收敛为 {ok:false,reason}，绝不抛错，
 * 由 catalog 决定降级形态。fetchImpl 默认 globalThis.fetch（Node 20 原生），测试注入假实现。
 * @param {{fetchImpl?: Function, signal?: AbortSignal, baseUrl?: string, timeoutMs?: number}} options
 */
export async function fetchRemoteJobs(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const baseUrl = (options.baseUrl || AI_JOB_BASE_URL).replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? AI_JOB_TIMEOUT_MS;
  const externalSignal = options.signal;

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetchImpl(`${baseUrl}/api/jobs`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res || res.ok !== true) {
      return { ok: false, reason: AIJOB_DEGRADE_REASONS.httpError };
    }

    let payload;
    try {
      payload = await res.json();
    } catch {
      return { ok: false, reason: AIJOB_DEGRADE_REASONS.badPayload };
    }
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) {
      return { ok: false, reason: AIJOB_DEGRADE_REASONS.badPayload };
    }

    const sourceLabel = asText(payload.source) || REMOTE_SOURCE_LABEL;
    const { items, stats } = normalizeRemoteItems(payload.items, { sourceLabel });
    return {
      ok: true,
      reason: null,
      sourceLabel,
      snapshotAt: asText(payload.snapshotAt) || null,
      hasMore: Boolean(payload.has_more),
      pageToken: asText(payload.page_token) || null,
      items,
      stats,
    };
  } catch (err) {
    if (timedOut) return { ok: false, reason: AIJOB_DEGRADE_REASONS.timeout };
    return { ok: false, reason: AIJOB_DEGRADE_REASONS.unreachable };
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}
