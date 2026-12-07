import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import {
  _resetForTest,
  callLlm,
  getMatch,
  validateDimension,
} from '../llmClient.js';
import { buildCandidateCorpus } from '../ruleEngine.js';

const job = jobs[0];
const parsedJob = parseJobProfile(job);
const parsedResume = parseResumeFromJson(candidate);
const candidateCorpus = buildCandidateCorpus(candidate);

// 取真实原文子串构造合规 LLM 载荷，保证证据校验可通过
const validD3 = {
  score: 86,
  verdict: '满足',
  rationale: '实习职责与 JD 高度对应',
  jdQuote: job.jdRawText.split('。')[1],
  candidateQuote: candidate.experiences[0].description,
  deductions: ['会员流失治理经验有限'],
};
const validD5 = {
  score: 90,
  verdict: '部分满足',
  rationale: '仅一条值班线索',
  jdQuote: job.jdRawText.split('。')[3],
  candidateQuote: candidate.experiences[3].metrics[1],
  deductions: ['值班频率待确认'],
};

function llmPayload(overrides = {}) {
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            d3Experience: validD3,
            d5RiskFit: validD5,
            summary: '整体匹配度高，建议投递。',
            ...overrides,
          }),
        },
      },
    ],
  };
}

const mockFetchOk = vi.fn(async () =>
  new Response(JSON.stringify(llmPayload()), { status: 200, headers: { 'Content-Type': 'application/json' } }),
);

beforeEach(() => {
  _resetForTest();
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('证据与 schema 校验（纯函数）', () => {
  const baseCtx = { dimension: 'd3Experience', layer: 'llm', job, candidateCorpus };

  it('合规载荷通过校验并规范化', () => {
    const normalized = validateDimension(validD3, baseCtx);
    expect(normalized).not.toBeNull();
    expect(normalized.dimension).toBe('d3Experience');
    expect(normalized.weight).toBe(0.25);
  });

  it('jdQuote 不是 JD 原文子串时丢弃（返回 null）', () => {
    const dropped = validateDimension({ ...validD3, jdQuote: '这是原文里根本不存在的一句话' }, baseCtx);
    expect(dropped).toBeNull();
  });

  it('分数越界 / verdict 非法时丢弃', () => {
    expect(validateDimension({ ...validD3, score: 120 }, baseCtx)).toBeNull();
    expect(validateDimension({ ...validD3, verdict: '还行' }, baseCtx)).toBeNull();
  });
});

describe('getMatch 降级与缓存', () => {
  it('无环境变量：直接落 fixture，degraded=true 且不发起任何网络请求', async () => {
    const fetchSpy = vi.fn();
    const out = await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: fetchSpy });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_not_configured');
    expect(out.result.jobId).toBe(job.id);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('mock LLM 成功：degraded=false，语义维度采用 LLM 结论', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const out = await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: mockFetchOk });
    expect(out.degraded).toBe(false);
    expect(out.degradeReason).toBeNull();
    const d3 = out.result.dimensions.find((d) => d.dimension === 'd3Experience');
    expect(d3.score).toBe(86);
    expect(d3.jdQuote).toBe(validD3.jdQuote);
    // 规则层维度仍由规则产出
    const d1 = out.result.dimensions.find((d) => d.dimension === 'd1HardGate');
    expect(d1.layer).toBe('rule');
  });

  it('mock LLM 超时（AbortError）：不抛错，自动落 fixture', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const abortFetch = vi.fn(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    const out = await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: abortFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_unreachable');
    // 重试 1 次 => 共 2 次尝试
    expect(abortFetch).toHaveBeenCalledTimes(2);
  });

  it('mock LLM 坏 JSON：落 fixture 并标注 llm_unreachable', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const badJsonFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'not-a-json' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const out = await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: badJsonFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_unreachable');
  });

  it('LLM 返回缺证据的维度：该维度丢弃并回退 fixture，整体标记降级', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const partialFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify(
            llmPayload({
              d3Experience: { ...validD3, candidateQuote: '简历中不存在的伪造经历' },
            }),
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const out = await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: partialFetch });
    expect(out.degraded).toBe(true);
    expect(out.degradeReason).toBe('llm_invalid_payload');
    const d3 = out.result.dimensions.find((d) => d.dimension === 'd3Experience');
    // 被丢弃后使用 fixture 同维卡片
    expect(d3.candidateQuote).not.toBe('简历中不存在的伪造经历');
  });

  it('缓存命中：同一组合第二次调用不再请求 LLM', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const freshFetch = vi.fn(mockFetchOk.getMockImplementation());
    await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: freshFetch });
    await getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl: freshFetch });
    expect(freshFetch).toHaveBeenCalledTimes(1);
  });
});

describe('callLlm 重试与错误类型', () => {
  it('首次失败、第二次成功时正常返回', async () => {
    vi.stubEnv('EVIDPATH_LLM_BASE_URL', 'https://llm.example.test/v1');
    vi.stubEnv('EVIDPATH_LLM_API_KEY', 'test-key');
    const flaky = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(llmPayload()), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    const parsed = await callLlm([], flaky);
    expect(parsed.d3Experience.score).toBe(86);
    expect(flaky).toHaveBeenCalledTimes(2);
  });
});
