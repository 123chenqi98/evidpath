import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { loadFixture as loadMatchFixture } from '../../scoring/llmClient.js';
import { buildPlanRuleBase } from '../planEngine.js';
import { buildInterviewRuleBase } from '../interviewEngine.js';
import {
  _resetForTest,
  getPlan,
  getInterview,
  loadPlanFixture,
  loadInterviewFixture,
} from '../planningLlmClient.js';

const job = jobs[0];
const parsedJob = parseJobProfile(job);
const parsedResume = parseResumeFromJson(candidate);
const matchResult = loadMatchFixture(job.id);

const planCtx = { job, candidate, parsedJob, parsedResume, matchResult };
const interviewCtx = { job, candidate, parsedJob };

const rulePlan = buildPlanRuleBase(planCtx);
const ruleInterview = buildInterviewRuleBase(interviewCtx);
const ruleActions = rulePlan.steps.flatMap((step) => step.items);
const ruleQuestions = ruleInterview.groups.flatMap((group) => group.questions);

function jsonResponse(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

// 覆盖全部 actionId 的合规方案润色载荷
const planOkFetch = vi.fn(async () =>
  jsonResponse({
    choices: [
      {
        message: {
          content: JSON.stringify({
            actions: ruleActions.map((action) => ({
              actionId: action.actionId,
              suggestion: `润色后建议 ${action.actionId}（措辞调整，事实不变）`,
            })),
          }),
        },
      },
    ],
  }),
);

// 覆盖全部 questionId 的合规题单润色载荷
const interviewOkFetch = vi.fn(async () =>
  jsonResponse({
    choices: [
      {
        message: {
          content: JSON.stringify({
            questions: ruleQuestions.map((question) => ({
              questionId: question.questionId,
              stem: `润色题干 ${question.questionId}`,
              intent: `润色意图 ${question.questionId}`,
            })),
          }),
        },
      },
    ],
  }),
);

const abortFetch = vi.fn(async () => {
  throw Object.assign(new Error('aborted'), { name: 'AbortError' });
});

beforeEach(() => {
  _resetForTest();
  vi.unstubAllEnvs();
  planOkFetch.mockClear();
  interviewOkFetch.mockClear();
  abortFetch.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getPlan 降级三路径与缓存', () => {
  it('无环境变量：直接落 fixture，degraded=true 且不发起网络请求', async () => {
    const fetchSpy = vi.fn();
    const out = await getPlan({ ...planCtx, fetchImpl: fetchSpy });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_not_configured');
    expect(out.result).toEqual(loadPlanFixture(job.id));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('mock LLM 成功：degraded=false，仅 suggestion 被润色，证据字段保持规则层原值', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const out = await getPlan({ ...planCtx, fetchImpl: planOkFetch });
    expect(out.degraded).toBe(false);
    expect(out.degradeReason).toBeNull();

    const liveActions = out.result.steps.flatMap((step) => step.items);
    expect(liveActions).toHaveLength(ruleActions.length);
    liveActions.forEach((action, index) => {
      expect(action.suggestion).toContain('润色后建议');
      // LLM 无法污染证据链：溯源字段与动作类型完全保持规则层原值
      expect(action.sourceQuote).toBe(ruleActions[index].sourceQuote);
      expect(action.sourceField).toBe(ruleActions[index].sourceField);
      expect(action.actionType).toBe(ruleActions[index].actionType);
      expect(action.basisDimension).toBe(ruleActions[index].basisDimension);
    });
  });

  it('mock LLM 超时（AbortError）：重试 1 次后整体回落 fixture', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const out = await getPlan({ ...planCtx, fetchImpl: abortFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_unreachable');
    expect(out.result).toEqual(loadPlanFixture(job.id));
    expect(abortFetch).toHaveBeenCalledTimes(2);
  });

  it('LLM 润色载荷缺 actionId：校验失败，落 fixture 并标注 llm_invalid_payload', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const partialFetch = vi.fn(async () =>
      jsonResponse({
        choices: [
          {
            message: {
              // 故意漏掉最后一个 actionId
              content: JSON.stringify({
                actions: ruleActions.slice(0, -1).map((action) => ({
                  actionId: action.actionId,
                  suggestion: '润色后建议',
                })),
              }),
            },
          },
        ],
      }),
    );
    const out = await getPlan({ ...planCtx, fetchImpl: partialFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_invalid_payload');
    expect(out.result).toEqual(loadPlanFixture(job.id));
  });

  it('缓存命中：同一组合第二次调用不再请求 LLM', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    await getPlan({ ...planCtx, fetchImpl: planOkFetch });
    await getPlan({ ...planCtx, fetchImpl: planOkFetch });
    expect(planOkFetch).toHaveBeenCalledTimes(1);
  });
});

describe('getInterview 降级三路径', () => {
  it('无环境变量：直接落 fixture，degraded=true 且不发起网络请求', async () => {
    const fetchSpy = vi.fn();
    const out = await getInterview({ ...interviewCtx, fetchImpl: fetchSpy });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_not_configured');
    expect(out.result).toEqual(loadInterviewFixture(job.id));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('mock LLM 成功：degraded=false，仅 stem/intent 被润色，应答要点与证据引用不变', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const out = await getInterview({ ...interviewCtx, fetchImpl: interviewOkFetch });
    expect(out.degraded).toBe(false);

    const liveQuestions = out.result.groups.flatMap((group) => group.questions);
    expect(liveQuestions).toHaveLength(ruleQuestions.length);
    liveQuestions.forEach((question, index) => {
      expect(question.stem).toContain('润色题干');
      expect(question.intent).toContain('润色意图');
      expect(question.answerPoints).toEqual(ruleQuestions[index].answerPoints);
      expect(question.evidenceQuote).toBe(ruleQuestions[index].evidenceQuote);
      expect(question.questionType).toBe(ruleQuestions[index].questionType);
    });
  });

  it('mock LLM 超时（AbortError）：重试 1 次后整体回落 fixture', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const out = await getInterview({ ...interviewCtx, fetchImpl: abortFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_unreachable');
    expect(out.result).toEqual(loadInterviewFixture(job.id));
    expect(abortFetch).toHaveBeenCalledTimes(2);
  });

  it('LLM 润色载荷缺 questionId：校验失败，落 fixture 并标注 llm_invalid_payload', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const partialFetch = vi.fn(async () =>
      jsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                questions: ruleQuestions.slice(0, -1).map((question) => ({
                  questionId: question.questionId,
                  stem: '润色题干',
                  intent: '润色意图',
                })),
              }),
            },
          },
        ],
      }),
    );
    const out = await getInterview({ ...interviewCtx, fetchImpl: partialFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_invalid_payload');
    expect(out.result).toEqual(loadInterviewFixture(job.id));
  });
});
