// S56 岗位统计口径：官方统计（公司/岗位）与快照实测（27 届/本科起可投/可浏览记录）分开计算。
// 纪律：
// 1. 官方数字只来自 data/catalog-stats.json，服务端不得写死常量；
// 2. 文件缺失或非法时降级为快照实测值并标 degraded=true，绝不假装是官方数；
// 3. 计数为纯函数，时钟与文件读取全部由调用方注入。
import { readFile } from 'node:fs/promises';

const STATS_FILE = new URL('../../data/catalog-stats.json', import.meta.url);

/** 学历序位：只有大专/本科（≤2）算「本科起可投」，未注明不臆断计入 */
const EDUCATION_RANK = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

export const CATALOG_DEFINITIONS = {
  companies: '汇总表官方统计：收录的招聘企业数（按企业去重）。',
  positions: '汇总表官方统计：收录的招聘职位数；一条招聘公告可能包含多个职位。',
  campus2027: '当前快照中届别字段命中 2027 / 27届 的可浏览记录数。',
  bachelorReachable: '当前快照中学历门槛为大专、专科或本科的可浏览记录数。',
};

function asText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function toCount(value) {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric >= 0 ? numeric : null;
}

/** 届别命中 2027/27届：与前端岗位池统计同一口径（含 '2027' 或 '27'） */
export function isCohort2027(cohortRequired) {
  const text = asText(cohortRequired);
  return text.includes('2027') || text.includes('27');
}

/** 快照实测三项计数：纯聚合，空数组全 0 */
export function countSnapshotStats(items) {
  const list = Array.isArray(items) ? items : [];
  let campus2027 = 0;
  let bachelorReachable = 0;
  const companies = new Set();

  for (const job of list) {
    if (isCohort2027(job?.cohortRequired)) campus2027 += 1;
    const rank = EDUCATION_RANK[job?.educationRequired];
    if (rank !== undefined && rank <= EDUCATION_RANK.本科) bachelorReachable += 1;
    const company = asText(job?.company);
    if (company) companies.add(company);
  }

  return { browsableRecords: list.length, campus2027, bachelorReachable, distinctCompanies: companies.size };
}

/** 官方统计文件规范化：字段缺失或类型非法一律返回 null，由调用方降级 */
export function normalizeOfficialStats(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const companies = toCount(raw.companies);
  const positions = toCount(raw.positions);
  if (companies === null || positions === null) return null;
  return {
    sourceLabel: asText(raw.sourceLabel),
    snapshotRev: toCount(raw.snapshotRev),
    snapshotAt: asText(raw.snapshotAt),
    companies,
    positions,
    definitions: {
      ...CATALOG_DEFINITIONS,
      ...(raw.definitions && typeof raw.definitions === 'object' ? raw.definitions : {}),
    },
  };
}

/** 读取官方统计文件；readFileImpl 可注入，读取/解析失败返回 degraded 而非抛错 */
export async function loadOfficialStats(options = {}) {
  const read = options.readFileImpl ?? readFile;
  const file = options.file ?? STATS_FILE;
  try {
    const raw = JSON.parse(await read(file, 'utf-8'));
    const official = normalizeOfficialStats(raw);
    return official ? { official, degraded: false } : { official: null, degraded: true };
  } catch {
    return { official: null, degraded: true };
  }
}

/**
 * 统计响应信封：官方数与实测数分列，页面可据此区分「官方口径」与「当前可浏览记录数」。
 * 官方文件缺失时公司/岗位降级为快照实测（去重公司与记录数），并置 degraded=true。
 */
export function buildJobStatsEnvelope({ items, snapshotAt, sourceLabel, official, degraded = false }) {
  const measured = countSnapshotStats(items);
  return {
    source: 'catalog_stats',
    sourceLabel: official?.sourceLabel || asText(sourceLabel),
    snapshotAt: official?.snapshotAt || asText(snapshotAt) || null,
    snapshotRev: official?.snapshotRev ?? null,
    // 官方口径：来自汇总表统计文件；缺失时降级为快照实测并在 officialSource 中标注
    companies: official ? official.companies : measured.distinctCompanies,
    positions: official ? official.positions : measured.browsableRecords,
    officialSource: Boolean(official),
    degraded: Boolean(degraded) || !official,
    // 实测口径：当前可浏览快照的确定性计数
    campus2027: measured.campus2027,
    bachelorReachable: measured.bachelorReachable,
    browsableRecords: measured.browsableRecords,
    definitions: official?.definitions ?? CATALOG_DEFINITIONS,
  };
}
