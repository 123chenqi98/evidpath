/**
 * S57 岗位池统计四卡纯函数模型。
 * 数值全部来自 GET /api/jobs/stats；接口失败时 UI 传 null，四卡显「—」，
 * 绝不用 0 冒充真实统计。口径文案优先使用接口返回的 definitions。
 */
import type { JobStatsResponse } from '@/types';

export type PoolStatKey = 'companies' | 'positions' | 'campus2027' | 'bachelorReachable';

/** 与服务端 server/jobs/catalogStats.js CATALOG_DEFINITIONS 同文，接口缺字段时兜底。 */
export const FALLBACK_STAT_DEFINITIONS: Record<PoolStatKey, string> = {
  companies: '汇总表官方统计：收录的招聘企业数（按企业去重）。',
  positions: '汇总表官方统计：收录的招聘职位数；一条招聘公告可能包含多个职位。',
  campus2027: '当前快照中届别字段命中 2027 / 27届 的可浏览记录数。',
  bachelorReachable: '当前快照中学历门槛为大专、专科或本科的可浏览记录数。',
};

export interface PoolStatCardModel {
  key: PoolStatKey;
  label: string;
  value: string;
  /** 数值是否真实可用；false 时展示「—」。 */
  available: boolean;
  definition: string;
}

export interface StatsSourceMeta {
  sourceLabel: string;
  /** 快照时间按北京时间（Asia/Shanghai）格式化后的字符串；无法解析为空串。 */
  snapshotBeijing: string;
  snapshotAtRaw: string;
  browsableRecords: string;
  officialSource: boolean;
}

export function formatStatCount(value: unknown): string {
  // null/undefined/空串必须显式回落，注意 Number(null)===0 的陷阱。
  if (value === null || value === undefined || value === '') return '—';
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 0) return '—';
  return numeric.toLocaleString('zh-CN');
}

function definitionOf(stats: JobStatsResponse | null, key: PoolStatKey): string {
  const remote = stats?.definitions?.[key];
  return typeof remote === 'string' && remote.trim() ? remote : FALLBACK_STAT_DEFINITIONS[key];
}

/** 构建四张统计卡；stats 为 null（接口失败）时全部不可用并显「—」。 */
export function buildPoolStatCards(stats: JobStatsResponse | null): PoolStatCardModel[] {
  const cards: Array<{ key: PoolStatKey; label: string; raw: unknown }> = [
    { key: 'companies', label: '收录公司', raw: stats?.companies },
    { key: 'positions', label: '收录岗位', raw: stats?.positions },
    { key: 'campus2027', label: '27 届岗位', raw: stats?.campus2027 },
    { key: 'bachelorReachable', label: '本科起可投', raw: stats?.bachelorReachable },
  ];
  return cards.map((card) => {
    const isValid = card.raw !== null && card.raw !== undefined && card.raw !== ''
      && Number.isInteger(Number(card.raw)) && Number(card.raw) >= 0;
    return {
      key: card.key,
      label: card.label,
      value: formatStatCount(card.raw),
      available: stats !== null && isValid,
      definition: definitionOf(stats, card.key),
    };
  });
}

/** 把 ISO 时间格式化为北京时间字符串（YYYY-MM-DD HH:mm:ss）；非法输入返回空串。 */
export function formatBeijingDateTime(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return '';
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  try {
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(time));
    const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    const year = pick('year');
    const month = pick('month');
    const day = pick('day');
    const hour = pick('hour');
    const minute = pick('minute');
    const second = pick('second');
    if (!year || !month || !day) return '';
    return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
  } catch {
    return '';
  }
}

/** 抽取来源行所需元信息；stats 为空时返回 null。 */
export function buildStatsSourceMeta(stats: JobStatsResponse | null): StatsSourceMeta | null {
  if (!stats || typeof stats !== 'object') return null;
  const sourceLabel = typeof stats.sourceLabel === 'string' && stats.sourceLabel.trim()
    ? stats.sourceLabel.trim()
    : '27届网申汇总表';
  return {
    sourceLabel,
    snapshotBeijing: formatBeijingDateTime(stats.snapshotAt),
    snapshotAtRaw: typeof stats.snapshotAt === 'string' ? stats.snapshotAt : '',
    browsableRecords: formatStatCount(stats.browsableRecords),
    officialSource: stats.officialSource === true,
  };
}
