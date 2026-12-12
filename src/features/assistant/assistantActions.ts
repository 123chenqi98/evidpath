// S11 助手薄编排层：意图路由 → api.ts 现有函数 → 动作卡数据，是助手模块唯一允许触网的位置。
// 纪律：
// 1. 只调用 src/lib/api.ts 既有封装，不新增 fetch、不接 SSE/WebSocket，助手只读不代写。
// 2. 澄清/兜底分支零触网、零伪造；接口失败直接抛错，由面板生成可重试错误卡（复用 ApiError 信息）。
// 3. 数据卡原样透传接口信封与 degraded，固定提示语保留「演示数据均为虚构、离线分析快照」口径。
// 4. S42：仅当「意图无法识别 = 开放式问题」且用户自填模型已配置时走模型问答；
//    模型只做解释与建议，不参与任何评分；未配置或服务端判定未配置时回落既有确定性链路。
import { jobs } from '@/data/seed';
import {
  fetchAssistantModelReply,
  fetchComparison,
  fetchDashboardOverview,
  fetchJobs,
  fetchMatch,
} from '@/lib/api';
import type {
  AssistantCard,
  AssistantJobBrief,
  IntentRoute,
  Job,
} from '@/types';
import {
  ASSISTANT_MODEL_NOTICE,
  normalizeModelSettings,
  shouldUseModel,
} from './assistantModel';
import type { AssistantAnswerMeta, AssistantModelSettings } from './assistantModel';
import { hasUnparsedResidual, routeIntent } from './intentRouter';

/** 可识别指令示例：help/unknown/澄清卡复用同一份事实，不散播第二份文案 */
export const ASSISTANT_COMMAND_EXAMPLES = [
  '找岗位 数据分析',
  'JOB-001 匹配评分',
  '对比 JOB-001 JOB-002',
  '查投递进度',
  '解析简历',
  '帮助',
];

/**
 * S51 底栏快捷按钮：与帮助文本声明的六种能力一一对应（找岗位/匹配评分/对比/查进度/解析简历/帮助）。
 * 命令原文直接复用 ASSISTANT_COMMAND_EXAMPLES，不复制第二份指令文案。
 */
const QUICK_COMMAND_LABELS = ['找岗位', '匹配评分', '对比', '查进度', '解析简历', '帮助'];

export const ASSISTANT_QUICK_COMMANDS: Array<{ label: string; command: string }> =
  QUICK_COMMAND_LABELS.map((label, index) => ({
    label,
    command: ASSISTANT_COMMAND_EXAMPLES[index],
  }));

const SEED_JOB_IDS = jobs.map((job) => job.id);

function toJobBrief(job: Job): AssistantJobBrief {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    city: job.city,
    direction: job.direction,
  };
}

/** 前端本地过滤：岗位名/城市/技能词等字段做 token 命中打分，取分最高的前 3 条 */
function filterJobsByKeyword(allJobs: Job[], keyword: string): Job[] {
  const tokens = keyword
    .split(' ')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return allJobs.slice(0, 3);

  const scored = allJobs
    .map((job) => {
      const haystack = [
        job.id,
        job.company,
        job.title,
        job.city,
        job.direction,
        job.recruitType,
        ...job.requiredSkills,
        ...job.preferredSkills,
      ]
        .join(' ')
        .toLowerCase();
      const hits = tokens.filter((token) => haystack.includes(token)).length;
      return { job, hits };
    })
    .filter((entry) => entry.hits > 0)
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        a.job.id.localeCompare(b.job.id, 'en'),
    );
  return scored.slice(0, 3).map((entry) => entry.job);
}

function buildClarifyCard(route: IntentRoute): AssistantCard {
  const invalid = route.entities.invalidJobIds.join('、');
  let text: string;
  switch (route.reason) {
    case 'missing_job_id':
      text = '请在指令里带上岗位 id，例如「JOB-001 匹配评分」，我才能查询对应评分。';
      break;
    case 'job_id_not_found':
      text = `虚构岗位种子中不存在 ${invalid}。当前可选岗位为 ${SEED_JOB_IDS.join('、')}，请核对 id 后重试。`;
      break;
    case 'compare_too_few':
      text = '岗位对比至少需要 2 个合法岗位 id，例如「对比 JOB-001 JOB-002」。';
      break;
    case 'compare_too_many':
      text = '一次最多对比 5 个岗位，请减少 id 数量后重试。';
      break;
    default:
      text = '指令信息不足，请换一种说法或参考下面的可识别指令。';
  }
  return {
    kind: 'clarify',
    degraded: null,
    text,
    nav: null,
    suggestions: ASSISTANT_COMMAND_EXAMPLES,
  };
}

/** S51 抽不到实体时的澄清卡：明确说明「没有检索」，并给出可直接点的正确说法 */
function buildSearchClarifyCard(): AssistantCard {
  return {
    kind: 'clarify',
    degraded: null,
    text:
      '我没能从这句话里识别出岗位方向、城市或技能，所以没有直接检索，也没有把整句当成关键词。' +
      '可以换成「找岗位 数据分析 杭州」这样的说法，或点下面的快捷指令。',
    nav: null,
    suggestions: ASSISTANT_COMMAND_EXAMPLES,
  };
}

function buildHelpCard(): AssistantCard {
  return {
    kind: 'help',
    degraded: null,
    text: '我是循岗助手，可用自然语言或快捷指令帮你找岗位、查匹配分、对比岗位、看投递进度与解析简历。演示数据均为虚构，分析结果均为离线分析快照。可识别指令示例：',
    nav: null,
    suggestions: ASSISTANT_COMMAND_EXAMPLES,
  };
}

function buildUnknownCard(): AssistantCard {
  return {
    kind: 'unknown',
    degraded: null,
    text:
      '我是内置的确定性规则助手，当前没有可用的模型 Key，只能识别固定指令并调用现有分析引擎，不会编造岗位、分数或建议。' +
      '想聊开放式问题（改简历、模拟面试、解释不匹配原因），可在「模型设置」填入你自己的 Base URL、模型名与 Key。可识别指令示例：',
    nav: null,
    suggestions: ASSISTANT_COMMAND_EXAMPLES,
  };
}

function buildResumeCard(): AssistantCard {
  return {
    kind: 'resume',
    degraded: null,
    text: '在「01 准备 · 简历解析」中可使用样例李明档案，或上传文本型 PDF 解析为结构化档案，后续所有评分与证据都以该档案为事实基线。',
    nav: { tab: 'resume' },
  };
}

async function resolveFindJobs(route: IntentRoute, rawText: string): Promise<AssistantCard> {
  const keyword = route.entities.keyword;
  // S51：没有抽到实体时绝不拿整句去搜；只剩礼貌语/泛称（如「推荐岗位」）才沿用展示前 3 条
  if (!keyword && hasUnparsedResidual(rawText)) return buildSearchClarifyCard();

  const response = await fetchJobs();
  const matched = filterJobsByKeyword(response.items, keyword);
  const text =
    matched.length > 0
      ? keyword
        ? // S51：实体检索会同时命中虚构种子与远程聚合条目，不再声称「均来自虚构种子」
          `按「${keyword}」匹配到 ${matched.length} 个岗位（最多展示 3 条），虚构种子与远程校招源混合展示。`
        : `为你展示前 ${matched.length} 个虚构校招岗位，可在岗位池继续筛选。`
      : `没有找到包含「${keyword}」的岗位，可换个关键词，或到岗位池浏览全部岗位。`;
  return {
    kind: 'jobs',
    // 岗位列表接口无 degraded 字段：虚构种子本身即离线数据，按无 key 下恒 true 标注
    degraded: true,
    text,
    nav: { tab: 'jobs' },
    jobs: matched.map(toJobBrief),
  };
}

async function resolveMatch(route: IntentRoute): Promise<AssistantCard> {
  const jobId = route.entities.validJobIds[0];
  const response = await fetchMatch(jobId);
  const { item } = response;
  return {
    kind: 'match',
    degraded: response.degraded,
    text: `${item.jobId} 总分 ${item.totalScore} 分 · 决策档「${item.decision}」。${item.summary}`,
    nav: { tab: 'cluster', payload: { jobId: item.jobId } },
    match: response,
  };
}

async function resolveCompare(route: IntentRoute): Promise<AssistantCard> {
  const response = await fetchComparison(route.entities.validJobIds);
  const { item } = response;
  const top = item.ranking[0] ?? null;
  const text = top
    ? `首选 ${top.jobId}（${top.totalScore} 分 · 决策档「${top.decision}」）：${item.recommendation?.reason ?? '依据五维加权总分确定性排序。'}`
    : '所选岗位的分析引擎均未产出有效结果，请稍后重试或更换岗位。';
  return {
    kind: 'compare',
    degraded: response.degraded,
    text,
    nav: { tab: 'compare', payload: { jobIds: item.selectedJobIds } },
    comparison: response,
  };
}

async function resolveProgress(): Promise<AssistantCard> {
  const response = await fetchDashboardOverview();
  const { funnel, todos } = response.item;
  const text = `投递记录共 ${funnel.total} 条 · 待办 ${todos.length} 项。漏斗各阶段明细与待办流转可在「04 追踪 · 投递追踪」处理。`;
  return {
    kind: 'progress',
    degraded: response.degraded,
    text,
    nav: { tab: 'applications' },
    dashboard: response,
  };
}

/**
 * 一次提问的解析结果：动作卡（既有确定性链路）或模型回答（开放式问题 + 已配置 Key）。
 * 面板按 kind 分派到 CardView / AnswerView。
 */
export type AssistantResolution =
  | { kind: 'card'; card: AssistantCard }
  | { kind: 'answer'; answer: string; meta: AssistantAnswerMeta };

export interface AssistantResolveOptions {
  /** 面板内存态里的模型设置；空设置即「未配置」，行为与无该能力时完全一致 */
  modelSettings?: Partial<AssistantModelSettings> | null;
}

/**
 * 模型问答：仅在开放式问题且已配置时调用。
 * 服务端回 configured=false 时返回 null，由调用方回落既有意图路由；
 * 已配置但超时/失败直接抛错，由面板生成可重试错误卡。
 */
async function resolveModelAnswer(
  question: string,
  settings: AssistantModelSettings,
): Promise<AssistantResolution | null> {
  const response = await fetchAssistantModelReply({
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    question,
  });

  if (!response.configured) return null;

  const answer = typeof response.item?.answer === 'string' ? response.item.answer.trim() : '';
  if (answer.length === 0) {
    throw new Error(
      response.message ?? '模型暂时不可用，请检查 Base URL、模型名与网络后重试。',
    );
  }

  return {
    kind: 'answer',
    answer,
    meta: {
      model: response.item?.model || settings.model,
      provider: '用户自填模型 Key',
      notice: ASSISTANT_MODEL_NOTICE,
    },
  };
}

/** 既有确定性链路：意图路由 + 现有接口，无 Key 时行为与 S11 完全一致 */
async function resolveDeterministic(route: IntentRoute, rawText: string): Promise<AssistantCard> {
  switch (route.intent) {
    case 'help':
      return buildHelpCard();

    case 'resume':
      return buildResumeCard();

    case 'unknown':
      return buildUnknownCard();

    case 'match':
      if (route.reason !== 'ok') return buildClarifyCard(route);
      return resolveMatch(route);

    case 'compare':
      if (route.reason !== 'ok') return buildClarifyCard(route);
      return resolveCompare(route);

    case 'find_jobs':
      return resolveFindJobs(route, rawText);

    case 'progress':
      return resolveProgress();

    default:
      return buildUnknownCard();
  }
}

/**
 * 执行一条用户提问：先纯路由判定；开放式问题且模型已配置时优先问模型，
 * 其余意图与「未配置」状态一律走既有确定性链路。接口错误向上抛，由 UI 层生成可重试错误卡。
 */
export async function resolveUserMessage(
  rawText: string,
  options: AssistantResolveOptions = {},
): Promise<AssistantResolution> {
  const route = routeIntent(rawText);
  const settings = normalizeModelSettings(options.modelSettings);

  if (shouldUseModel(route, settings)) {
    const reply = await resolveModelAnswer(rawText, settings);
    if (reply) return reply;
  }

  return { kind: 'card', card: await resolveDeterministic(route, rawText) };
}
