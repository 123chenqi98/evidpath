// 循岗 EvidPath · S3 LLM 语义层客户端（可降级）
// 纪律：密钥只从环境变量读；前端永不接触；15s 超时 + 重试 1 次；
// 证据缺失结论丢弃并记降级日志；任何失败都回退 fixture，绝不向上抛 500。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIMENSION_ORDER,
  DIMENSION_WEIGHT,
  ENGINE_VERSION,
  LLM_MAX_RETRY,
  LLM_TIMEOUT_MS,
  VALID_VERDICTS,
} from './scoringConstants.js';
import { buildRuleBase, computeTotal, decide } from './ruleEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, 'fixtures');

// 内存缓存：同一 (jobId, candidateId) 组合不重复调用 LLM
const resultCache = new Map();

// 降级日志：仅内存，供排障与演示说明，不写盘
export const degradeLog = [];

export class LlmError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

export function isLlmConfigured() {
  return Boolean(process.env.EVIDPATH_LLM_BASE_URL && process.env.EVIDPATH_LLM_API_KEY);
}

export function loadFixture(jobId) {
  const file = path.join(FIXTURE_DIR, `MATCH-${jobId}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

// ---- 单维度 schema + 证据完整性校验（纯函数，失败返回 null，不抛异常）----
export function validateDimension(raw, ctx) {
  if (!raw || typeof raw !== 'object') return null;
  const { dimension, layer, job, candidateCorpus } = ctx;
  const score = Number(raw.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  if (!VALID_VERDICTS.includes(raw.verdict)) return null;
  if (typeof raw.jdQuote !== 'string' || !job.jdRawText.includes(raw.jdQuote)) return null;
  if (typeof raw.candidateQuote !== 'string' || !candidateCorpus.includes(raw.candidateQuote)) {
    return null;
  }
  if (typeof raw.rationale !== 'string' || raw.rationale.length === 0) return null;
  const deductions = Array.isArray(raw.deductions)
    ? raw.deductions.filter((d) => typeof d === 'string')
    : [];
  return {
    dimension,
    weight: DIMENSION_WEIGHT[dimension],
    layer,
    rationale: raw.rationale,
    score,
    verdict: raw.verdict,
    jdQuote: raw.jdQuote,
    candidateQuote: raw.candidateQuote,
    deductions,
  };
}

function buildMessages(ctx) {
  const { job, candidateCorpus, d3Signal, d5Signal } = ctx;
  return [
    {
      role: 'system',
      content:
        '你是严谨的人岗匹配评审。只依据给定材料判断，禁止编造材料中不存在的事实。' +
        '必须输出 JSON 对象，schema：{"d3Experience":{score,verdict,rationale,jdQuote,candidateQuote,deductions[]},' +
        '"d5RiskFit":{score,verdict,rationale,jdQuote,candidateQuote,deductions[]},"summary":string}。' +
        'verdict 只能取「满足/部分满足/缺失/硬伤」；jdQuote 必须是 JD 原文子串，candidateQuote 必须是简历语料子串；' +
        'deductions 为字符串数组。无证据的结论不要输出。',
    },
    {
      role: 'user',
      content: [
        `【JD 原文】${job.jdRawText}`,
        `【简历语料】${candidateCorpus}`,
        `【规则参考信号】D3 词面重合度 ${d3Signal.score}，命中词：${d3Signal.matchedTerms.join('、') || '无'}；` +
          `D5 风险线索数 ${d5Signal.clues.length}，标签：${d5Signal.riskTags.join('、') || '无'}`,
        '请输出 D3 经历相关度与 D5 风险适配两个维度的评分与双向证据，以及一段总体结论 summary。',
      ].join('\n'),
    },
  ];
}

// 单次 LLM 调用：15s 超时，非 2xx / 解析失败均抛 LlmError
async function callOnce(messages, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${process.env.EVIDPATH_LLM_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.EVIDPATH_LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.EVIDPATH_LLM_MODEL || 'gpt-4o-mini',
        messages,
        temperature: 0,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new LlmError('llm_http_error', `LLM 返回状态 ${res.status}`);
    }
    const payload = await res.json();
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      throw new LlmError('llm_bad_payload', 'LLM 响应缺少 choices[0].message.content');
    }
    try {
      return JSON.parse(content);
    } catch (cause) {
      throw new LlmError('llm_bad_json', 'LLM 返回内容不是合法 JSON', cause);
    }
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if (err?.name === 'AbortError') {
      throw new LlmError('llm_timeout', `LLM 调用超过 ${LLM_TIMEOUT_MS}ms 未响应`, err);
    }
    throw new LlmError('llm_network_error', 'LLM 网络不可达', err);
  } finally {
    clearTimeout(timer);
  }
}

// 带重试的调用：首次失败后重试 LLM_MAX_RETRY 次
export async function callLlm(messages, fetchImpl = globalThis.fetch) {
  let lastError;
  for (let attempt = 0; attempt <= LLM_MAX_RETRY; attempt += 1) {
    try {
      return await callOnce(messages, fetchImpl);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function logDegrade(reason, jobId, detail) {
  degradeLog.push({ at: new Date().toISOString(), reason, jobId, detail });
}

function assemble({ ruleBase, d3, d5, summary, jobId, candidateId }) {
  const byKey = {
    d1HardGate: ruleBase.d1,
    d2Skill: ruleBase.d2,
    d3Experience: d3,
    d4Quantitative: ruleBase.d4,
    d5RiskFit: d5,
  };
  const dimensions = DIMENSION_ORDER.map((key) => byKey[key]);
  const totalScore = computeTotal(dimensions);
  return {
    id: `MATCH-${jobId}`,
    jobId,
    candidateId,
    engineVersion: ENGINE_VERSION,
    dimensions,
    totalScore,
    riskTags: ruleBase.d5Signal.riskTags,
    decision: decide(totalScore, ruleBase.d1.verdict),
    summary,
  };
}

/**
 * 混合引擎主入口。
 * @returns {{ result: object, degraded: boolean, degradeReason: string|null }}
 */
export async function getMatch({ job, candidate, parsedJob, parsedResume, fetchImpl = globalThis.fetch }) {
  const cacheKey = `${job.id}:${candidate.id}`;
  const cached = resultCache.get(cacheKey);
  if (cached) return cached;

  const ruleBase = buildRuleBase({ job, candidate, parsedJob, parsedResume });
  const fixture = loadFixture(job.id);

  if (!isLlmConfigured()) {
    const output = { result: fixture, degraded: true, degradeReason: 'llm_not_configured' };
    resultCache.set(cacheKey, output);
    logDegrade('llm_not_configured', job.id, '环境变量缺失，直接使用离线 fixture');
    return output;
  }

  let parsed;
  try {
    parsed = await callLlm(
      buildMessages({
        job,
        candidateCorpus: ruleBase.candidateCorpus,
        d3Signal: ruleBase.d3Signal,
        d5Signal: ruleBase.d5Signal,
      }),
      fetchImpl,
    );
  } catch (err) {
    logDegrade('llm_unreachable', job.id, err.message);
    const output = { result: fixture, degraded: true, degradeReason: 'llm_unreachable' };
    resultCache.set(cacheKey, output);
    return output;
  }

  const d3 = validateDimension(parsed.d3Experience, {
    dimension: 'd3Experience',
    layer: 'llm',
    job,
    candidateCorpus: ruleBase.candidateCorpus,
  });
  const d5 = validateDimension(parsed.d5RiskFit, {
    dimension: 'd5RiskFit',
    layer: 'hybrid',
    job,
    candidateCorpus: ruleBase.candidateCorpus,
  });

  if (!d3 || !d5) {
    logDegrade(
      'llm_invalid_payload',
      job.id,
      `d3 ${d3 ? 'ok' : 'dropped'} / d5 ${d5 ? 'ok' : 'dropped'}，缺失或证据不合规的维度已丢弃`,
    );
    // 部分降级：合规维度保留，不合规维度回退 fixture 同维卡片
    const fixtureD3 = fixture.dimensions.find((d) => d.dimension === 'd3Experience');
    const fixtureD5 = fixture.dimensions.find((d) => d.dimension === 'd5RiskFit');
    const result = assemble({
      ruleBase,
      d3: d3 ?? fixtureD3,
      d5: d5 ?? fixtureD5,
      summary: typeof parsed.summary === 'string' && parsed.summary.length > 0 ? parsed.summary : fixture.summary,
      jobId: job.id,
      candidateId: candidate.id,
    });
    const output = { result, degraded: true, degradeReason: 'llm_invalid_payload' };
    resultCache.set(cacheKey, output);
    return output;
  }

  const result = assemble({
    ruleBase,
    d3,
    d5,
    summary: typeof parsed.summary === 'string' && parsed.summary.length > 0 ? parsed.summary : fixture.summary,
    jobId: job.id,
    candidateId: candidate.id,
  });
  const output = { result, degraded: false, degradeReason: null };
  resultCache.set(cacheKey, output);
  return output;
}

// 测试专用：清空缓存与降级日志
export function _resetForTest() {
  resultCache.clear();
  degradeLog.length = 0;
}
