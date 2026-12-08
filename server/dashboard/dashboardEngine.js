// 循岗 EvidPath · S9 求职全景仪表盘引擎（纯函数、依赖注入、全部可单测）
// 纪律：
// - 只 import 复用既有模块（statusMachine / scoringConstants），不重写任何引擎逻辑；
// - 引擎本身不发请求、不碰全局：matchResults 由路由层用 getMatch 预取后注入；
// - 不做任何写操作：不建单、不改状态、不持久化，只读聚合 applications 与 MatchResult；
// - 待办合法下一步唯一来自 statusMachine.nextStatuses，禁止自造；
// - 证据提示只引用 MatchResult 原文 jdQuote/candidateQuote，禁止杜撰；
// - 分母为 0 时转化率置 null 并标注，任何输出禁止 NaN/Infinity。
import {
  APPLICATION_STATUSES,
  isTerminalStatus,
  nextStatuses,
} from '../applications/statusMachine.js';
import { DIMENSION_ORDER } from '../scoring/scoringConstants.js';
import {
  DASHBOARD_ENGINE_VERSION,
  GAP_SCORE_THRESHOLD,
  SCORE_BUCKETS,
} from './dashboardConstants.js';

// 主链阶段：相邻转化率只统计这条链（待投递→已投递→笔试→面试中→Offer）
const MAIN_CHAIN = ['待投递', '已投递', '笔试', '面试中', 'Offer'];

// 每维度证据提示上限（任务书硬性口径）
const EVIDENCE_HINTS_MAX = 3;

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

/** 分数分桶：阈值唯一来源 SCORE_BUCKETS，从高到低匹配 */
export function bucketForScore(score) {
  const numeric = Number(score);
  const hit = SCORE_BUCKETS.find((bucket) => numeric >= bucket.min);
  return hit ? hit.key : SCORE_BUCKETS[SCORE_BUCKETS.length - 1].key;
}

/**
 * 投递漏斗：七态固定顺序计数 + 总量 + 主链相邻转化率。
 * 分母为 0 时 rate=null、denominatorZero=true，杜绝 NaN/Infinity。
 */
function buildFunnel(applications) {
  const countByStatus = new Map(APPLICATION_STATUSES.map((status) => [status, 0]));
  for (const app of applications) {
    if (countByStatus.has(app.status)) {
      countByStatus.set(app.status, countByStatus.get(app.status) + 1);
    }
  }

  const stages = APPLICATION_STATUSES.map((status) => ({
    status,
    count: countByStatus.get(status),
  }));

  const conversions = [];
  for (let index = 0; index < MAIN_CHAIN.length - 1; index += 1) {
    const from = MAIN_CHAIN[index];
    const to = MAIN_CHAIN[index + 1];
    const fromCount = countByStatus.get(from) ?? 0;
    const toCount = countByStatus.get(to) ?? 0;
    const denominatorZero = fromCount === 0;
    conversions.push({
      from,
      to,
      fromCount,
      toCount,
      denominatorZero,
      rate: denominatorZero ? null : round4(toCount / fromCount),
    });
  }

  return { stages, total: applications.length, conversions };
}

/**
 * 分数与档位分布：逐岗分数行（含缺失 matchResult 的空态行）+ 分桶计数 + 决策档位计数。
 * decisionCounts 只聚合实际出现的 decision 值，不硬编码档位 key。
 */
function buildScoreDistribution(jobs, matchResults) {
  const jobScores = jobs.map((job) => {
    const match = matchResults[job.id];
    if (!match) {
      return {
        jobId: job.id,
        title: job.title,
        available: false,
        totalScore: null,
        decision: null,
        bucket: null,
      };
    }
    return {
      jobId: job.id,
      title: job.title,
      available: true,
      totalScore: match.totalScore,
      decision: match.decision,
      bucket: bucketForScore(match.totalScore),
    };
  });

  const bucketCountMap = new Map(SCORE_BUCKETS.map((bucket) => [bucket.key, 0]));
  const decisionCountMap = new Map();
  const missingJobIds = [];
  let matchedJobCount = 0;

  for (const row of jobScores) {
    if (!row.available) {
      missingJobIds.push(row.jobId);
      continue;
    }
    matchedJobCount += 1;
    bucketCountMap.set(row.bucket, (bucketCountMap.get(row.bucket) ?? 0) + 1);
    decisionCountMap.set(row.decision, (decisionCountMap.get(row.decision) ?? 0) + 1);
  }

  const bucketCounts = SCORE_BUCKETS.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    count: bucketCountMap.get(bucket.key) ?? 0,
  }));

  // 确定性排序：先计数降序，平分按档位文案字典序升序
  const decisionCounts = [...decisionCountMap.entries()]
    .map(([decision, count]) => ({ decision, count }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.decision === b.decision) return 0;
      return a.decision < b.decision ? -1 : 1;
    });

  return { jobScores, bucketCounts, decisionCounts, matchedJobCount, missingJobIds };
}

/**
 * 能力缺口汇总：跨岗位统计低分明细维度（score < 阈值，等于阈值不计）。
 * 按 occurrenceCount 降序、再按 avgScore 升序；evidenceHints 为真实原文子串，每维度最多 3 条。
 */
function buildCapabilityGaps(jobs, matchResults) {
  const gapMap = new Map();

  // 以 jobs 种子顺序 + DIMENSION_ORDER 固定顺序遍历，保证聚合与证据截取完全确定
  for (const job of jobs) {
    const match = matchResults[job.id];
    if (!match || !Array.isArray(match.dimensions)) continue;

    for (const dimensionKey of DIMENSION_ORDER) {
      const card = match.dimensions.find((item) => item.dimension === dimensionKey);
      if (!card) continue;
      const score = Number(card.score);
      if (!Number.isFinite(score) || score >= GAP_SCORE_THRESHOLD) continue;

      let aggregate = gapMap.get(dimensionKey);
      if (!aggregate) {
        aggregate = {
          dimension: dimensionKey,
          scoreSum: 0,
          occurrenceCount: 0,
          jobs: [],
          evidenceHints: [],
        };
        gapMap.set(dimensionKey, aggregate);
      }
      aggregate.occurrenceCount += 1;
      aggregate.scoreSum += score;
      aggregate.jobs.push(job.id);
      if (aggregate.evidenceHints.length < EVIDENCE_HINTS_MAX) {
        aggregate.evidenceHints.push({
          jobId: job.id,
          jdQuote: card.jdQuote,
          candidateQuote: card.candidateQuote,
        });
      }
    }
  }

  const orderRank = new Map(DIMENSION_ORDER.map((key, index) => [key, index]));
  return [...gapMap.values()]
    .map((aggregate) => ({
      dimension: aggregate.dimension,
      occurrenceCount: aggregate.occurrenceCount,
      avgScore: round1(aggregate.scoreSum / aggregate.occurrenceCount),
      jobs: aggregate.jobs,
      evidenceHints: aggregate.evidenceHints,
    }))
    .sort((a, b) => {
      if (b.occurrenceCount !== a.occurrenceCount) return b.occurrenceCount - a.occurrenceCount;
      if (a.avgScore !== b.avgScore) return a.avgScore - b.avgScore;
      return (orderRank.get(a.dimension) ?? 0) - (orderRank.get(b.dimension) ?? 0);
    });
}

/**
 * 待办清单：仅非终态记录，合法下一步唯一取自 statusMachine.nextStatuses；
 * 按 updatedAt 倒序（原生稳定排序，同时间保持输入顺序）。
 */
function buildTodos(applications, jobs) {
  const titleByJobId = new Map(jobs.map((job) => [job.id, job.title]));
  return applications
    .filter((app) => !isTerminalStatus(app.status))
    .slice()
    .sort((a, b) => {
      if (a.updatedAt < b.updatedAt) return 1;
      if (a.updatedAt > b.updatedAt) return -1;
      return 0;
    })
    .map((app) => ({
      applicationId: app.id,
      jobId: app.jobId,
      title: titleByJobId.get(app.jobId) ?? null,
      status: app.status,
      nextStatuses: nextStatuses(app.status),
      note: typeof app.note === 'string' ? app.note : '',
    }));
}

/**
 * 仪表盘统一入口（纯函数）。
 * @param {object} input
 * @param {Array}  input.applications     投递记录（store 倒序深拷贝产物，引擎只读不改）
 * @param {Array}  input.jobs             岗位种子
 * @param {object} input.matchResults     {jobId: MatchResult} 映射，路由层预取注入
 * @param {string[]} [input.degradedJobIds] getMatch 降级/失败的岗位 id，路由层注入
 * @returns 只读 overview，空输入给出全零值结构，不抛错、无 NaN/Infinity
 */
export function buildOverview({
  applications = [],
  jobs = [],
  matchResults = {},
  degradedJobIds = [],
} = {}) {
  const safeApplications = Array.isArray(applications) ? applications : [];
  const safeJobs = Array.isArray(jobs) ? jobs : [];
  const safeMatchResults =
    matchResults && typeof matchResults === 'object' && !Array.isArray(matchResults) ? matchResults : {};
  const degradedSet = new Set(Array.isArray(degradedJobIds) ? degradedJobIds : []);

  return {
    engineVersion: DASHBOARD_ENGINE_VERSION,
    funnel: buildFunnel(safeApplications),
    scoreDistribution: buildScoreDistribution(safeJobs, safeMatchResults),
    capabilityGaps: buildCapabilityGaps(safeJobs, safeMatchResults),
    todos: buildTodos(safeApplications, safeJobs),
    overallDegraded: degradedSet.size > 0,
  };
}
