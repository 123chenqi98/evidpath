// 循岗 EvidPath · S4 方案/题单 LLM 语义润色层（可降级）
// 纪律（与 S3 同构）：
// - 复用 S3 的环境变量判定、15s 超时、重试 1 次与 fetch 注入；
// - LLM 只负责措辞润色：方案仅润色 suggestion，题单仅润色 stem/intent；
// - sourceQuote / evidenceQuote / answerPoints 等证据与事实字段永不取自 LLM，
//   LLM 无法污染证据链；任何失败都回退 fixture，绝不向上抛 500。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callLlm, isLlmConfigured } from '../scoring/llmClient.js';
import { buildPlanRuleBase } from './planEngine.js';
import { buildInterviewRuleBase } from './interviewEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, 'fixtures');

// 两类产物各自独立缓存，同一 (jobId, candidateId) 不重复调用 LLM
const planCache = new Map();
const interviewCache = new Map();

// 降级日志：仅内存，供排障与演示说明，不写盘
export const planningDegradeLog = [];

export function loadPlanFixture(jobId) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `PLAN-${jobId}.json`), 'utf-8'));
}

export function loadInterviewFixture(jobId) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `INTERVIEW-${jobId}.json`), 'utf-8'));
}

function logDegrade(reason, jobId, detail) {
  planningDegradeLog.push({ at: new Date().toISOString(), reason, jobId, detail });
}

function allPlanActions(rulePlan) {
  return rulePlan.steps.flatMap((step) => step.items);
}

function allQuestions(ruleInterview) {
  return ruleInterview.groups.flatMap((group) => group.questions);
}

function isNonEmptyString(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

// ---- 方案润色校验：只接受覆盖全部 actionId 的 suggestion 字符串映射 ----
function validatePlanPolish(parsed, rulePlan) {
  if (!parsed || !Array.isArray(parsed.actions)) return null;
  const actions = allPlanActions(rulePlan);
  if (parsed.actions.length !== actions.length) return null;

  const polished = new Map();
  for (const entry of parsed.actions) {
    if (!entry || typeof entry.actionId !== 'string' || !isNonEmptyString(entry.suggestion, 120)) {
      return null;
    }
    if (polished.has(entry.actionId)) return null;
    polished.set(entry.actionId, entry.suggestion.trim());
  }
  for (const action of actions) {
    if (!polished.has(action.actionId)) return null;
  }
  return polished;
}

// ---- 题单润色校验：只接受覆盖全部 questionId 的 stem/intent 字符串映射 ----
function validateInterviewPolish(parsed, ruleInterview) {
  if (!parsed || !Array.isArray(parsed.questions)) return null;
  const questions = allQuestions(ruleInterview);
  if (parsed.questions.length !== questions.length) return null;

  const polished = new Map();
  for (const entry of parsed.questions) {
    if (
      !entry ||
      typeof entry.questionId !== 'string' ||
      !isNonEmptyString(entry.stem, 220) ||
      !isNonEmptyString(entry.intent, 120)
    ) {
      return null;
    }
    if (polished.has(entry.questionId)) return null;
    polished.set(entry.questionId, {
      stem: entry.stem.trim(),
      intent: entry.intent.trim(),
    });
  }
  for (const question of questions) {
    if (!polished.has(question.questionId)) return null;
  }
  return polished;
}

function buildPlanMessages(rulePlan) {
  const lines = allPlanActions(rulePlan).map(
    (action) =>
      `${action.actionId}｜${action.actionType}｜依据${action.basisDimension}｜来源引用：${action.sourceQuote}｜原建议：${action.suggestion}`,
  );
  return [
    {
      role: 'system',
      content:
        '你是严谨的求职决策编辑。只允许润色动作建议的措辞，禁止新增简历或 JD 中不存在的事实、技能、公司或数据，' +
        '禁止改变建议的动作类型与判断方向。必须输出 JSON 对象，schema：{"actions":[{"actionId":string,"suggestion":string}]}，' +
        '必须覆盖输入中的全部 actionId 且不得新增 id，suggestion 不超过 120 字。',
    },
    {
      role: 'user',
      content: ['【待润色动作清单】', ...lines, '请逐条输出润色后的 suggestion。'].join('\n'),
    },
  ];
}

function buildInterviewMessages(ruleInterview) {
  const lines = allQuestions(ruleInterview).map(
    (question) =>
      `${question.questionId}｜${question.questionType}｜原题干：${question.stem}｜原考察意图：${question.intent}`,
  );
  return [
    {
      role: 'system',
      content:
        '你是严谨的面试题设计编辑。只允许润色题干与考察意图的表述，禁止新增简历或 JD 中不存在的事实，' +
        '不得触及应答要点与证据引用。必须输出 JSON 对象，schema：' +
        '{"questions":[{"questionId":string,"stem":string,"intent":string}]}，' +
        '必须覆盖输入中的全部 questionId 且不得新增 id，stem 不超过 220 字、intent 不超过 120 字。',
    },
    {
      role: 'user',
      content: ['【待润色题目清单】', ...lines, '请逐条输出润色后的 stem 与 intent。'].join('\n'),
    },
  ];
}

function applyPlanPolish(rulePlan, polishedMap) {
  return {
    ...rulePlan,
    degraded: false,
    steps: rulePlan.steps.map((step) => ({
      ...step,
      items: step.items.map((item) => ({
        ...item,
        suggestion: polishedMap.get(item.actionId),
      })),
    })),
  };
}

function applyInterviewPolish(ruleInterview, polishedMap) {
  return {
    ...ruleInterview,
    degraded: false,
    groups: ruleInterview.groups.map((group) => ({
      ...group,
      questions: group.questions.map((question) => {
        const polished = polishedMap.get(question.questionId);
        return { ...question, stem: polished.stem, intent: polished.intent };
      }),
    })),
  };
}

/**
 * 定向方案主入口。
 * @returns {{ result: object, degraded: boolean, degradeReason: string|null }}
 */
export async function getPlan({
  job,
  candidate,
  parsedJob,
  parsedResume,
  matchResult,
  fetchImpl = globalThis.fetch,
}) {
  const cacheKey = `${job.id}:${candidate.id}`;
  const cached = planCache.get(cacheKey);
  if (cached) return cached;

  const rulePlan = buildPlanRuleBase({ job, candidate, parsedJob, parsedResume, matchResult });
  const fixture = loadPlanFixture(job.id);

  if (!isLlmConfigured()) {
    const output = { result: fixture, degraded: true, degradeReason: 'llm_not_configured' };
    planCache.set(cacheKey, output);
    logDegrade('llm_not_configured', job.id, '环境变量缺失，直接使用离线方案 fixture');
    return output;
  }

  let parsed;
  try {
    parsed = await callLlm(buildPlanMessages(rulePlan), fetchImpl);
  } catch (err) {
    logDegrade('llm_unreachable', job.id, err.message);
    const output = { result: fixture, degraded: true, degradeReason: 'llm_unreachable' };
    planCache.set(cacheKey, output);
    return output;
  }

  const polishedMap = validatePlanPolish(parsed, rulePlan);
  if (!polishedMap) {
    logDegrade('llm_invalid_payload', job.id, '润色载荷缺项或越界，整体回落 fixture');
    const output = { result: fixture, degraded: true, degradeReason: 'llm_invalid_payload' };
    planCache.set(cacheKey, output);
    return output;
  }

  const output = {
    result: applyPlanPolish(rulePlan, polishedMap),
    degraded: false,
    degradeReason: null,
  };
  planCache.set(cacheKey, output);
  return output;
}

/**
 * 面试题单主入口。
 * @returns {{ result: object, degraded: boolean, degradeReason: string|null }}
 */
export async function getInterview({
  job,
  candidate,
  parsedJob,
  fetchImpl = globalThis.fetch,
}) {
  const cacheKey = `${job.id}:${candidate.id}`;
  const cached = interviewCache.get(cacheKey);
  if (cached) return cached;

  const ruleInterview = buildInterviewRuleBase({ job, candidate, parsedJob });
  const fixture = loadInterviewFixture(job.id);

  if (!isLlmConfigured()) {
    const output = { result: fixture, degraded: true, degradeReason: 'llm_not_configured' };
    interviewCache.set(cacheKey, output);
    logDegrade('llm_not_configured', job.id, '环境变量缺失，直接使用离线题单 fixture');
    return output;
  }

  let parsed;
  try {
    parsed = await callLlm(buildInterviewMessages(ruleInterview), fetchImpl);
  } catch (err) {
    logDegrade('llm_unreachable', job.id, err.message);
    const output = { result: fixture, degraded: true, degradeReason: 'llm_unreachable' };
    interviewCache.set(cacheKey, output);
    return output;
  }

  const polishedMap = validateInterviewPolish(parsed, ruleInterview);
  if (!polishedMap) {
    logDegrade('llm_invalid_payload', job.id, '润色载荷缺项或越界，整体回落 fixture');
    const output = { result: fixture, degraded: true, degradeReason: 'llm_invalid_payload' };
    interviewCache.set(cacheKey, output);
    return output;
  }

  const output = {
    result: applyInterviewPolish(ruleInterview, polishedMap),
    degraded: false,
    degradeReason: null,
  };
  interviewCache.set(cacheKey, output);
  return output;
}

// 测试专用：清空缓存与降级日志
export function _resetForTest() {
  planCache.clear();
  interviewCache.clear();
  planningDegradeLog.length = 0;
}
