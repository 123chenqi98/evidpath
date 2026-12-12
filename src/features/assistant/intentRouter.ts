// S11 确定性意图路由：文本入、意图对象出的纯函数。
// 纪律：
// 1. 不 import fetch / DOM / React，只依赖静态种子数据与类型，node 环境可直接单测。
// 2. 七意图与关键词严格对齐任务书路由表；多意图命中按表中顺序取第一个，
//    唯一例外：compare 与 match 同时出现且合法 id ≥2 时归 compare。
// 3. 只做规则判定，不编造任何岗位/分数/建议；不合法输入一律落澄清或 unknown。
// 4. S51：find_jobs 的关键词改为「从整句抽取城市/方向/技能实体」，抽不到返回空串，
//    由编排层回落澄清卡，绝不把整句原文当检索关键词。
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

// ---- S51 自然语言实体抽取：城市 / 岗位方向 / 技能 ----
// 纪律：
// 1. 词表只负责把整句里的可检索词认出来，不编造岗位事实、不参与评分、不触网。
// 2. 抽不到实体时返回空 keyword；调用方必须回落澄清，绝不把整句原文当关键词。
// 3. 匹配前统一规范化（小写、标点转空格、空白折叠），长词优先且区间互斥，避免重复命中。

export interface EntityLexiconEntry {
  canonical: string;
  aliases: string[];
}

export type EntityCategory = 'city' | 'direction' | 'skill';

export interface SearchQueryEntities {
  cities: string[];
  directions: string[];
  skills: string[];
  /** 按原文出现顺序去重的检索词；空串表示整句没有可检索实体 */
  keyword: string;
}

/** 常见校招城市 + 特殊口径（与岗位池 splitCities 的口径词一致） */
const CITY_LEXICON: string[] = [
  '北京', '上海', '广州', '深圳', '杭州', '南京', '苏州', '成都', '武汉', '西安',
  '长沙', '合肥', '青岛', '天津', '重庆', '厦门', '宁波', '无锡', '郑州', '济南',
  '大连', '福州', '南昌', '昆明', '贵阳', '太原', '长春', '哈尔滨', '沈阳', '石家庄',
  '南宁', '兰州', '乌鲁木齐', '佛山', '东莞', '珠海', '温州', '嘉兴', '湖州', '绍兴',
  '金华', '台州', '泉州', '烟台', '常州', '徐州', '全国多地', '海外', '境外',
];

/** 岗位方向词表：canonical 与种子 direction 取值同词，保证抽到的词能直接命中岗位字段 */
const DIRECTION_LEXICON: EntityLexiconEntry[] = [
  {
    canonical: 'AI 数据分析',
    aliases: ['ai 数据分析', 'ai数据分析', '人工智能', '大模型', '机器学习', '数据科学', '数据挖掘'],
  },
  {
    canonical: 'BI 分析',
    aliases: ['bi 分析', 'bi分析', '商业分析', '经营分析', '业务分析'],
  },
  {
    canonical: '数据研发',
    aliases: ['数据研发', '数据开发', '数据工程', '数据仓库', '数仓', '大数据', 'etl'],
  },
  {
    canonical: '数据分析',
    aliases: ['数据分析', '数据分析师', '数据分析岗', '数据运营', '分析'],
  },
];

/** 技能词表：只收岗位 JD 里真实出现过的硬技能；单字母缩写（如 R）不收，避免误命中 */
const SKILL_LEXICON: EntityLexiconEntry[] = [
  { canonical: 'SQL', aliases: ['sql'] },
  { canonical: 'Python', aliases: ['python'] },
  { canonical: 'Excel', aliases: ['excel'] },
  { canonical: 'Tableau', aliases: ['tableau'] },
  { canonical: 'FineBI', aliases: ['finebi', 'fine bi'] },
  { canonical: 'Spark', aliases: ['spark'] },
  { canonical: 'Hive', aliases: ['hive'] },
  { canonical: 'Java', aliases: ['java'] },
  { canonical: 'Scala', aliases: ['scala'] },
  { canonical: 'pandas', aliases: ['pandas'] },
  { canonical: '统计学', aliases: ['统计学', '统计'] },
  { canonical: '数据可视化', aliases: ['数据可视化'] },
];

/**
 * 口语填充词：仅用于判断「这句话除礼貌语与泛称之外还剩不剩内容」，本身不参与检索。
 * 长词在前，避免「帮我」先被「我」拆坏。
 */
const SEARCH_FILLER_WORDS: string[] = [
  '帮我', '我想', '我要', '想看', '想找', '有没有', '什么', '哪些', '几个', '一些',
  '一下', '看看', '麻烦', '适合', '岗位', '职位', '工作', '机会', '推荐',
  '找', '想', '要', '我', '你', '的', '了', '吗', '呢', '吧', '啊', '个', '份',
  '好', '去', '在', '做', '干', '有', '请', '下', '点', '能', '可以', '给', '说',
  '这', '那', '些',
];

interface EntityMatch {
  canonical: string;
  category: EntityCategory;
  start: number;
}

/** 长词优先、区间互斥的实体扫描：同一段文字不会被两个别名重复计入 */
function collectEntityMatches(
  text: string,
  entries: EntityLexiconEntry[],
  category: EntityCategory,
): EntityMatch[] {
  const taken = new Array<boolean>(text.length).fill(false);
  const matches: EntityMatch[] = [];
  const pairs = entries
    .flatMap((entry) => entry.aliases.map((alias) => ({ canonical: entry.canonical, alias })))
    .sort((a, b) => b.alias.length - a.alias.length || a.alias.localeCompare(b.alias, 'en'));

  for (const { canonical, alias } of pairs) {
    let from = 0;
    while (from <= text.length - alias.length) {
      const start = text.indexOf(alias, from);
      if (start === -1) break;
      const end = start + alias.length;
      let free = true;
      for (let index = start; index < end; index += 1) {
        if (taken[index]) {
          free = false;
          break;
        }
      }
      if (free) {
        for (let index = start; index < end; index += 1) taken[index] = true;
        matches.push({ canonical, category, start });
      }
      from = end;
    }
  }
  return matches;
}

function uniqueByOrder(values: string[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      ordered.push(value);
    }
  }
  return ordered;
}

/**
 * 从自然语言整句里抽取可检索实体（城市 / 岗位方向 / 技能），纯函数、不触网。
 * 返回空 keyword 表示「这句话里没有可检索实体」，调用方必须回落澄清而不是拿整句去搜。
 */
export function extractSearchEntities(rawText: string): SearchQueryEntities {
  const safeRaw = typeof rawText === 'string' ? rawText : '';
  const text = normalizeText(safeRaw);
  if (text.length === 0) {
    return { cities: [], directions: [], skills: [], keyword: '' };
  }

  const cityMatches = collectEntityMatches(
    text,
    CITY_LEXICON.map((city) => ({ canonical: city, aliases: [city.toLowerCase()] })),
    'city',
  );
  const directionMatches = collectEntityMatches(text, DIRECTION_LEXICON, 'direction');
  const skillMatches = collectEntityMatches(text, SKILL_LEXICON, 'skill');

  const ordered = [...cityMatches, ...directionMatches, ...skillMatches].sort(
    (a, b) => a.start - b.start,
  );

  const pick = (category: EntityCategory): string[] =>
    uniqueByOrder(
      ordered.filter((match) => match.category === category).map((match) => match.canonical),
    );

  return {
    cities: pick('city'),
    directions: pick('direction'),
    skills: pick('skill'),
    keyword: uniqueByOrder(ordered.map((match) => match.canonical)).join(' '),
  };
}

/**
 * 判断一句话在剔除指令词、岗位 id、标点与口语填充词之后是否还剩内容。
 * 仅用于「没有抽到实体」时区分「只说了一句泛泛的话」与「说了我听不懂的具体诉求」。
 */
export function hasUnparsedResidual(rawText: string): boolean {
  let residual = extractKeyword(typeof rawText === 'string' ? rawText : '');
  for (const filler of SEARCH_FILLER_WORDS) {
    residual = residual.split(filler).join(' ');
  }
  return residual.replace(WHITESPACE_PATTERN, '').length > 0;
}

function buildEntities(rawText: string): RouteEntities {
  const jobIds = extractJobIds(rawText);
  const validJobIds = jobIds.filter((id) => SEED_JOB_IDS.has(id));
  const invalidJobIds = jobIds.filter((id) => !SEED_JOB_IDS.has(id));
  return {
    jobIds,
    validJobIds,
    invalidJobIds,
    // 默认沿用残句口径：S42 的 shouldUseModel 用「剔除指令词后是否仍有自由文本」判断开放式问题，
    // 该判定不在 S51 白名单内，必须逐字保持；find_jobs 分支再单独换成实体词（见 routeIntent）。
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
 * 判定顺序：help → find_jobs → compare（含 match/compare 例外）→ match → progress → resume
 * → find_jobs 实体兜底 → unknown。
 * 兜底只发生在「常规指令词全部未命中」之后，不改变任何既有意图的优先级。
 */
export function routeIntent(rawText: string): IntentRoute {
  const safeRaw = typeof rawText === 'string' ? rawText : '';
  const normalized = normalizeText(safeRaw);
  const entities = buildEntities(safeRaw);
  const searchKeyword = extractSearchEntities(safeRaw).keyword;

  // 空字符串 / 纯标点 / 纯空白：无任何有效词元
  if (normalized.length === 0) {
    return route('unknown', entities, 'unrecognized');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.help)) {
    return route('help', entities, 'ok');
  }

  if (includesAny(normalized, INTENT_KEYWORDS.find_jobs)) {
    // S51：找岗位只带实体词（城市/方向/技能），绝不把整句残句当关键词；
    // 抽不到实体时 keyword 为空串，由编排层回落澄清卡。
    return route('find_jobs', { ...entities, keyword: searchKeyword }, 'ok');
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

  // S51 实体兜底：常规指令词全部未命中、但整句抽到了实体（城市/方向/技能）时按找岗位处理，
  // 例如「杭州有什么岗位」「我想去杭州」。keyword 仍是实体词，绝不回吐整句。
  // 抽不到实体则保持 unknown，开放式问题继续走模型能力说明卡。
  if (searchKeyword.length > 0) {
    return route('find_jobs', { ...entities, keyword: searchKeyword }, 'ok');
  }

  return route('unknown', entities, 'unrecognized');
}
