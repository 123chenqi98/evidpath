// 循岗 EvidPath · S8 多岗位横向对比引擎（纯函数、无状态、全部可单测）
// 纪律：
// - 只 import 复用 S2/S3 既有引擎（parseJobProfile / parseResumeFromJson / getMatch），不重写任何引擎逻辑；
// - 不新增 LLM 调用：对比与排序是对 getMatch 产物的纯规则聚合，降级标识原样透传；
// - 单岗 getMatch 异常捕获为 status:'failed' 并继续其余岗位，整体不抛 500；全部失败才返回可读错误态；
// - evidenceHints / recommendation.evidence 只引用 MatchResult 原文 jdQuote/candidateQuote，禁止杜撰。
import { parseJobProfile } from '../parsers/jobParser.js';
import { parseResumeFromJson } from '../parsers/resumeParser.js';
import { getMatch } from '../scoring/llmClient.js';
import { DIMENSION_ORDER } from '../scoring/scoringConstants.js';
import { COMPARE_ENGINE_VERSION, COMPARE_MAX, COMPARE_MIN, SCORE_BUCKETS } from './compareConstants.js';

// 默认引擎装配：生产路由直接使用；测试可注入替身模拟单岗异常，不改写任何引擎文件
const defaultEngines = { parseJobProfile, parseResumeFromJson, getMatch };

// 硬门槛优先口径：满足 / 部分满足视为通过，缺失 / 硬伤视为未通过
const HARD_GATE_PASS_VERDICTS = new Set(['满足', '部分满足']);

/**
 * 选择校验：非数组或去重后不足 2 个 → compare_too_few；超过 5 个 → compare_too_many；
 * 含未知 jobId → job_not_found；重复 id 先去重并标注 deduped，不直接报错。
 * @returns {{ok:boolean, code?:string, message?:string, jobIds:string[], deduped:boolean, unknownJobId?:string}}
 */
export function validateSelection(jobIds, allJobs) {
  if (!Array.isArray(jobIds)) {
    return {
      ok: false,
      code: 'compare_too_few',
      message: `横向对比至少选择 ${COMPARE_MIN} 个岗位`,
      jobIds: [],
      deduped: false,
    };
  }

  const normalized = [...new Set(jobIds.map((id) => String(id)))];
  const deduped = normalized.length !== jobIds.length;

  if (normalized.length < COMPARE_MIN) {
    return {
      ok: false,
      code: 'compare_too_few',
      message: `横向对比至少选择 ${COMPARE_MIN} 个岗位，当前仅 ${normalized.length} 个`,
      jobIds: normalized,
      deduped,
    };
  }

  if (normalized.length > COMPARE_MAX) {
    return {
      ok: false,
      code: 'compare_too_many',
      message: `横向对比最多选择 ${COMPARE_MAX} 个岗位，当前已选 ${normalized.length} 个`,
      jobIds: normalized,
      deduped,
    };
  }

  const knownIds = new Set(allJobs.map((job) => job.id));
  const unknownJobId = normalized.find((id) => !knownIds.has(id));
  if (unknownJobId) {
    return {
      ok: false,
      code: 'job_not_found',
      message: `选择中包含未知岗位：${unknownJobId}`,
      jobIds: normalized,
      deduped,
      unknownJobId,
    };
  }

  return { ok: true, jobIds: normalized, deduped };
}

/** 分数分桶：阈值唯一来源 SCORE_BUCKETS，从高到低匹配 */
export function bucketForScore(score) {
  const numeric = Number(score);
  const hit = SCORE_BUCKETS.find((bucket) => numeric >= bucket.min);
  return hit ? hit.key : 'low';
}

// 取权重最高的 N 个维度：权重降序，平分按 DIMENSION_ORDER 固定顺序，保证完全确定
function pickTopWeightDimensions(dimensions, limit) {
  const orderRank = new Map(DIMENSION_ORDER.map((key, index) => [key, index]));
  return [...dimensions]
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return (orderRank.get(a.dimension) ?? 0) - (orderRank.get(b.dimension) ?? 0);
    })
    .slice(0, limit);
}

function emptyDimensionScores() {
  const scores = {};
  for (const key of DIMENSION_ORDER) {
    scores[key] = null;
  }
  return scores;
}

function buildOkRow(base, result) {
  const dimensionScores = emptyDimensionScores();
  for (const card of result.dimensions) {
    dimensionScores[card.dimension] = card.score;
  }
  const hardGate = result.dimensions.find((card) => card.dimension === 'd1HardGate');
  return {
    ...base,
    status: 'ok',
    decision: result.decision,
    totalScore: result.totalScore,
    hardGateVerdict: hardGate ? hardGate.verdict : null,
    dimensionScores,
    riskTags: [...result.riskTags],
    // 证据提示：权重最高两个维度的 JD 原文子串，直接取自 MatchResult（已过原文校验，必然真实）
    evidenceHints: pickTopWeightDimensions(result.dimensions, 2).map((card) => ({
      dimension: card.dimension,
      score: card.score,
      verdict: card.verdict,
      jdQuote: card.jdQuote,
    })),
  };
}

function buildFailedRow(base, code, message) {
  return {
    ...base,
    status: 'failed',
    decision: null,
    totalScore: null,
    hardGateVerdict: null,
    dimensionScores: emptyDimensionScores(),
    riskTags: [],
    evidenceHints: [],
    error: { code, message },
  };
}

/**
 * 确定性排序：先 totalScore 降序；平分时硬门槛「满足/部分满足」者优先；
 * 再平分按 jobId 字典序升序。只接收 status='ok' 的行，输出带名次。
 */
export function rankRows(rows) {
  const comparable = rows.filter((row) => row.status === 'ok');
  const sorted = [...comparable].sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    const aPass = HARD_GATE_PASS_VERDICTS.has(a.hardGateVerdict);
    const bPass = HARD_GATE_PASS_VERDICTS.has(b.hardGateVerdict);
    if (aPass !== bPass) return aPass ? -1 : 1;
    if (a.jobId === b.jobId) return 0;
    return a.jobId < b.jobId ? -1 : 1;
  });
  return sorted.map((row, index) => ({
    rank: index + 1,
    jobId: row.jobId,
    title: row.title,
    company: row.company,
    city: row.city,
    totalScore: row.totalScore,
    scoreBucket: bucketForScore(row.totalScore),
    decision: row.decision,
    hardGateVerdict: row.hardGateVerdict,
  }));
}

// 推荐理由只允许引用排序与分数事实，证据取自榜首 MatchResult 原文
function buildRecommendation(ranking, matchByJobId) {
  const top = ranking[0];
  if (!top) return null;
  const topMatch = matchByJobId.get(top.jobId);
  if (!topMatch) return null;

  const reasonParts = [
    `在 ${ranking.length} 个入选岗位中，${top.title}（${top.jobId}）以总分 ${top.totalScore} 排名第 1，决策档位「${top.decision}」`,
  ];
  const runner = ranking[1];
  if (runner) {
    reasonParts.push(`次名 ${runner.title}（${runner.jobId}）总分 ${runner.totalScore}`);
    if (runner.totalScore === top.totalScore) {
      reasonParts.push(
        `二者总分相同，${top.jobId} 凭硬门槛结论「${top.hardGateVerdict}」优先于「${runner.hardGateVerdict}」`,
      );
    }
  }

  const evidence = pickTopWeightDimensions(topMatch.dimensions, 2).map((card) => ({
    jobId: top.jobId,
    dimension: card.dimension,
    jdQuote: card.jdQuote,
    candidateQuote: card.candidateQuote,
  }));

  return { topJobId: top.jobId, reason: reasonParts.join('；'), evidence };
}

/**
 * 组装多岗位横向对比。jobIds 须先过 validateSelection（去重后的合法 id）。
 * 任一个岗位引擎异常：该岗 row 标 status:'failed' 并继续其余岗位，整体不抛 500；
 * 全部失败时 allFailed=true、recommendation=null，由路由呈现可读错误态。
 */
export async function buildComparison({
  jobIds,
  jobs,
  candidate,
  parsedResume,
  deduped = false,
  engines = defaultEngines,
}) {
  const rows = [];
  const matchByJobId = new Map();
  const degradeReasonSet = new Set();
  let overallDegraded = false;

  for (const jobId of jobIds) {
    const job = jobs.find((item) => item.id === jobId);
    if (!job) {
      rows.push(buildFailedRow({ jobId, title: null, company: null, city: null }, 'job_not_found', '未知岗位，无法参与对比'));
      overallDegraded = true;
      degradeReasonSet.add('job_not_found');
      continue;
    }

    const base = { jobId: job.id, title: job.title, company: job.company, city: job.city };
    try {
      const parsedJob = engines.parseJobProfile(job);
      const match = await engines.getMatch({ job, candidate, parsedJob, parsedResume });
      matchByJobId.set(jobId, match.result);
      if (match.degraded) {
        overallDegraded = true;
        if (match.degradeReason) degradeReasonSet.add(match.degradeReason);
      }
      rows.push(buildOkRow(base, match.result));
    } catch (err) {
      overallDegraded = true;
      degradeReasonSet.add('compare_engine_error');
      rows.push(
        buildFailedRow(
          base,
          'compare_engine_error',
          err instanceof Error ? err.message : '对比引擎执行失败',
        ),
      );
    }
  }

  const ranking = rankRows(rows);
  const allFailed = rows.length > 0 && rows.every((row) => row.status === 'failed');

  return {
    engineVersion: COMPARE_ENGINE_VERSION,
    candidateId: candidate.id,
    selectedJobIds: [...jobIds],
    deduped,
    rows,
    ranking,
    recommendation: allFailed ? null : buildRecommendation(ranking, matchByJobId),
    overallDegraded,
    degradeReasons: [...degradeReasonSet],
    allFailed,
  };
}
