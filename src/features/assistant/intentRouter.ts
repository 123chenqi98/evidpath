// S11 确定性意图路由：文本入、意图对象出的纯函数。
// 纪律：
// 1. 不 import fetch / DOM / React，只依赖静态种子数据与类型，node 环境可直接单测。
// 2. 七意图与关键词严格对齐任务书路由表；多意图命中按表中顺序取第一个，
//    唯一例外：compare 与 match 同时出现且合法 id ≥2 时归 compare。
// 3. 只做规则判定，不编造任何岗位/分数/建议；不合法输入一律落澄清或 unknown。
import { jobs } from '@/data/seed';
import type {
  AssistantIntent,
  AssistantRouteReason,
  IntentRoute,
  RouteEntities,
} from '@/types';

/** 兼容 JOB-001 / job-001 / JOB001 / JOB_001 / JOB 001，三位数字后不允许再接数字 */
const JOB_ID_PATTERN = /job[-\s_]?(\d{3})(?!\d)/gi;

/** 种子岗位 id 白名单：非法 id 走澄清文案而非抛错 */
const SEED_JOB_IDS = new Set(jobs.map((job) => job.id));

/** 路由表关键词（唯一事实来源，禁止在组件里硬编码第二份） */
const INTENT_KEYWORDS: Record<Exclude<AssistantIntent, 'unknown'>, string[]> = {
  help: ['帮助', '怎么用', '能做什么', 'help'],
  find_jobs: ['找岗位', '找工作', '推荐', '数据', '分析', '实习', '校招'],
  match: ['匹配', '评分', '怎么样', '几分'],
  compare: ['对比', '比较'],
  progress: ['进度', '漏斗', '投递', '看板', '待办', '怎么样了'],
  resume: ['简历', '解析', '档案'],
};

/** 标点噪声统一替换为空格（含中英文常见标点），下划线保留给 id 提取在原文侧处理 */
const PUNCTUATION_PATTERN =
  /[，。！？；：、,.!?;:()（）[\]【】"'`~@#$%^&*+=|\\/<>{}]/g;

const WHITESPACE_PATTERN = /\s+/g;

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(PUNCTUATION_PATTERN, ' ')
    .replace(WHITESPACE_PATTERN, ' ')
    .trim();
}

function includesAny(haystack: string, words: string[]): boolean {
  return words.some((word) => haystack.includes(word.toLowerCase()));
}

/** 提取全部岗位 id 并归一化为大写带连字符形式，按首次出现顺序去重 */
export function extractJobIds(rawText: string): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const match of rawText.matchAll(JOB_ID_PATTERN)) {
    const normalized = `JOB-${match[1]}`;
    if (!seen.has(normalized)) {
      seen.add(normalized);
      ordered.push(normalized);
    }
  }
  return ordered;
}

/** find_jobs 自由关键词：剔除全部指令词、岗位 id 片段与标点噪声 */
export function extractKeyword(rawText: string): string {
  let text = rawText.toLowerCase();
  const allKeywords = Object.values(INTENT_KEYWORDS).flat();
  for (const word of allKeywords) {
    text = text.split(word.toLowerCase()).join(' ');
  }
  text = text.replace(JOB_ID_PATTERN, ' ');
  text = text.replace(PUNCTUATION_PATTERN, ' ').replace(WHITESPACE_PATTERN, ' ').trim();
  return text;
}

function buildEntities(rawText: string): RouteEntities {
  const jobIds = extractJobIds(rawText);
  const validJobIds = jobIds.filter((id) => SEED_JOB_IDS.has(id));
  const invalidJobIds = jobIds.filter((id) => !SEED_JOB_IDS.has(id));
  return {
    jobIds,
    validJobIds,
    invalidJobIds,
    keyword: extractKeyword(rawText),
  };
}

function route(
  intent: AssistantIntent,
  entities: RouteEntities,
  reason: AssistantRouteReason,
): IntentRoute {
  return { intent, entities, reason };
}

/**
 * 确定性意图路由：不触网、不抛错。
 * 判定顺序：help → find_jobs → compare（含 match/compare 例外）→ match → progress → resume → unknown。
 */
export function routeIntent(rawText: string): IntentRoute {
  const safeRaw = typeof rawText === 'string' ? rawText : '';
  const normalized = normalizeText(safeRaw);
  const entities = buildEntities(safeRaw);

  // 空字符串 / 纯标点 / 纯空白：无任何有效词元
  if (normalized.length === 0) {
    return route('unknown', entities, 'unrecognized');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.help)) {
    return route('help', entities, 'ok');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.find_jobs)) {
    return route('find_jobs', entities, 'ok');
  }

  // compare 优先于 match 的唯一例外：对比词出现即进入 compare 分支，再按合法 id 数量分流
  if (includesAny(normalized, INTENT_KEYWORDS.compare)) {
    if (entities.invalidJobIds.length > 0) {
      return route('compare', entities, 'job_id_not_found');
    }
    if (entities.validJobIds.length > 5) {
      return route('compare', entities, 'compare_too_many');
    }
    if (entities.validJobIds.length < 2) {
      return route('compare', entities, 'compare_too_few');
    }
    return route('compare', entities, 'ok');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.match)) {
    if (entities.jobIds.length === 0) {
      return route('match', entities, 'missing_job_id');
    }
    if (entities.invalidJobIds.length > 0) {
      return route('match', entities, 'job_id_not_found');
    }
    return route('match', entities, 'ok');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.progress)) {
    return route('progress', entities, 'ok');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.resume)) {
    return route('resume', entities, 'ok');
  }

  return route('unknown', entities, 'unrecognized');
}
