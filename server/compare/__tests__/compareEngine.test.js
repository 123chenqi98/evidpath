// S8 横向对比引擎单测：选择校验、行装配、排序确定性、证据真实子串、降级透传与异常收敛。
// 无 LLM 密钥环境下 overallDegraded=true 且不抛错；单岗异常只标 failed 不阻断其余岗位。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { getMatch, _resetForTest as resetMatchCache } from '../../scoring/llmClient.js';
import { buildCandidateCorpus } from '../../scoring/ruleEngine.js';
import { COMPARE_ENGINE_VERSION } from '../compareConstants.js';
import {
  bucketForScore,
  buildComparison,
  rankRows,
  validateSelection,
} from '../compareEngine.js';

const parsedResume = parseResumeFromJson(candidate);
const candidateCorpus = buildCandidateCorpus(candidate);
const allJobIds = jobs.map((job) => job.id);
const jobById = new Map(jobs.map((job) => [job.id, job]));

beforeEach(() => {
  resetMatchCache();
  vi.unstubAllEnvs();
});

describe('validateSelection 选择校验', () => {
  it('非数组 → compare_too_few', () => {
    const result = validateSelection(undefined, jobs);
    expect(result.ok).toBe(false);
    expect(result.code).toBe('compare_too_few');
  });

  it('仅 1 个岗位 → compare_too_few', () => {
    const result = validateSelection(['JOB-001'], jobs);
    expect(result.ok).toBe(false);
    expect(result.code).toBe('compare_too_few');
  });

  it('6 个岗位 → compare_too_many（数量校验先于存在性校验）', () => {
    const result = validateSelection([...allJobIds, 'JOB-006'], jobs);
    expect(result.ok).toBe(false);
    expect(result.code).toBe('compare_too_many');
  });

  it('含未知 jobId → job_not_found（数量合法时才校验存在性）', () => {
    const result = validateSelection(['JOB-001', 'JOB-404'], jobs);
    expect(result.ok).toBe(false);
    expect(result.code).toBe('job_not_found');
    expect(result.unknownJobId).toBe('JOB-404');
  });

  it('重复 id 先去重并标注 deduped，不直接报错', () => {
    const result = validateSelection(['JOB-001', 'JOB-001', 'JOB-002'], jobs);
    expect(result.ok).toBe(true);
    expect(result.deduped).toBe(true);
    expect(result.jobIds).toEqual(['JOB-001', 'JOB-002']);
  });

  it('合法且无重复 → ok 且 deduped=false', () => {
    const result = validateSelection(['JOB-001', 'JOB-002'], jobs);
    expect(result.ok).toBe(true);
    expect(result.deduped).toBe(false);
    expect(result.jobIds).toEqual(['JOB-001', 'JOB-002']);
  });
});

describe('buildComparison 行装配与口径一致', () => {
  it('行数 = 入选岗位数，每行五维分数齐全，totalScore 与对应 getMatch 完全一致', async () => {
    const selected = ['JOB-001', 'JOB-002', 'JOB-003'];
    const comparison = await buildComparison({
      jobIds: selected,
      jobs,
      candidate,
      parsedResume,
    });

    expect(comparison.engineVersion).toBe(COMPARE_ENGINE_VERSION);
    expect(comparison.candidateId).toBe(candidate.id);
    expect(comparison.selectedJobIds).toEqual(selected);
    expect(comparison.allFailed).toBe(false);
    expect(comparison.rows).toHaveLength(3);
    expect(comparison.rows.every((row) => row.status === 'ok')).toBe(true);

    for (const row of comparison.rows) {
      expect(Object.keys(row.dimensionScores).sort()).toEqual(
        ['d1HardGate', 'd2Skill', 'd3Experience', 'd4Quantitative', 'd5RiskFit'].sort(),
      );
      expect(Object.values(row.dimensionScores).every((score) => typeof score === 'number')).toBe(true);

      // 与直接调用 getMatch 的产物逐条对齐（缓存命中，同一对象口径）
      const job = jobById.get(row.jobId);
      const direct = await getMatch({
        job,
        candidate,
        parsedJob: parseJobProfile(job),
        parsedResume,
      });
      expect(row.totalScore).toBe(direct.result.totalScore);
      expect(row.decision).toBe(direct.result.decision);
      expect(row.hardGateVerdict).toBe(
        direct.result.dimensions.find((d) => d.dimension === 'd1HardGate').verdict,
      );
      expect(row.riskTags).toEqual(direct.result.riskTags);
    }
  });
});

describe('推荐排序确定性', () => {
  it('总分降序：JOB-001(91) 排在 JOB-003(88) 之前', async () => {
    const comparison = await buildComparison({
      jobIds: ['JOB-003', 'JOB-001'],
      jobs,
      candidate,
      parsedResume,
    });
    expect(comparison.ranking.map((item) => item.jobId)).toEqual(['JOB-001', 'JOB-003']);
    expect(comparison.ranking.map((item) => item.rank)).toEqual([1, 2]);
    expect(comparison.recommendation.topJobId).toBe('JOB-001');
  });

  it('平分时硬门槛「部分满足」优先于「硬伤」：JOB-005 与 JOB-002 同为 74 分', async () => {
    const comparison = await buildComparison({
      jobIds: ['JOB-002', 'JOB-005'],
      jobs,
      candidate,
      parsedResume,
    });
    expect(comparison.ranking.map((item) => item.jobId)).toEqual(['JOB-005', 'JOB-002']);
    expect(comparison.ranking[0].totalScore).toBe(74);
    expect(comparison.ranking[0].hardGateVerdict).toBe('部分满足');
    // 推荐理由必须陈述平分与硬门槛优先事实
    expect(comparison.recommendation.reason).toContain('总分相同');
    expect(comparison.recommendation.reason).toContain('硬门槛');
  });

  it('rankRows 纯函数：同分同硬门槛结论时按 jobId 字典序升序', () => {
    const synthetic = [
      { status: 'ok', jobId: 'JOB-005', title: '五', company: 'c', city: 'x', totalScore: 80, hardGateVerdict: '满足', decision: '匹配' },
      { status: 'ok', jobId: 'JOB-002', title: '二', company: 'c', city: 'x', totalScore: 80, hardGateVerdict: '满足', decision: '匹配' },
      { status: 'failed', jobId: 'JOB-009', title: '失败岗', company: 'c', city: 'x', totalScore: null, hardGateVerdict: null, decision: null },
    ];
    const ranking = rankRows(synthetic);
    expect(ranking.map((item) => item.jobId)).toEqual(['JOB-002', 'JOB-005']);
    expect(ranking.every((item) => item.scoreBucket === 'mid')).toBe(true);
  });

  it('同输入连跑两次 ranking deep equal', async () => {
    const first = await buildComparison({ jobIds: allJobIds, jobs, candidate, parsedResume });
    const second = await buildComparison({ jobIds: allJobIds, jobs, candidate, parsedResume });
    expect(second.ranking).toEqual(first.ranking);
    expect(second.recommendation).toEqual(first.recommendation);
  });
});

describe('证据均为真实原文子串', () => {
  it('recommendation.evidence 与 evidenceHints 的 jdQuote/candidateQuote 都来自真实语料', async () => {
    const comparison = await buildComparison({
      jobIds: ['JOB-001', 'JOB-002', 'JOB-003'],
      jobs,
      candidate,
      parsedResume,
    });

    for (const evidence of comparison.recommendation.evidence) {
      const job = jobById.get(evidence.jobId);
      expect(job.jdRawText.includes(evidence.jdQuote)).toBe(true);
      expect(candidateCorpus.includes(evidence.candidateQuote)).toBe(true);
      expect(typeof evidence.dimension).toBe('string');
    }

    for (const row of comparison.rows) {
      const job = jobById.get(row.jobId);
      expect(row.evidenceHints).toHaveLength(2);
      for (const hint of row.evidenceHints) {
        expect(job.jdRawText.includes(hint.jdQuote)).toBe(true);
      }
    }
  });
});

describe('降级透传与异常收敛', () => {
  it('无密钥环境：overallDegraded=true、原因 llm_not_configured 且不抛错', async () => {
    expect(process.env.EVIDPATH_LLM_BASE_URL).toBeUndefined();
    expect(process.env.EVIDPATH_LLM_API_KEY).toBeUndefined();
    const comparison = await buildComparison({
      jobIds: ['JOB-001', 'JOB-002'],
      jobs,
      candidate,
      parsedResume,
    });
    expect(comparison.overallDegraded).toBe(true);
    expect(comparison.degradeReasons).toContain('llm_not_configured');
    expect(comparison.allFailed).toBe(false);
  });

  it('单岗 getMatch 异常：该岗 failed、其余正常、整体不抛 500', async () => {
    const brokenEngines = {
      parseJobProfile,
      parseResumeFromJson,
      getMatch: vi.fn(async ({ job, ...rest }) => {
        if (job.id === 'JOB-003') throw new Error('match boom');
        return getMatch({ job, ...rest });
      }),
    };
    const comparison = await buildComparison({
      jobIds: ['JOB-001', 'JOB-003', 'JOB-005'],
      jobs,
      candidate,
      parsedResume,
      engines: brokenEngines,
    });

    const failedRow = comparison.rows.find((row) => row.jobId === 'JOB-003');
    expect(failedRow.status).toBe('failed');
    expect(failedRow.error.message).toBe('match boom');
    expect(comparison.rows.filter((row) => row.status === 'ok')).toHaveLength(2);
    // 失败岗不进入排序与推荐
    expect(comparison.ranking.map((item) => item.jobId)).not.toContain('JOB-003');
    expect(comparison.recommendation.topJobId).not.toBe('JOB-003');
    expect(comparison.overallDegraded).toBe(true);
    expect(comparison.degradeReasons).toContain('compare_engine_error');
  });

  it('全部岗位引擎异常：allFailed=true 且 recommendation=null 的可读错误态', async () => {
    const allBrokenEngines = {
      parseJobProfile,
      parseResumeFromJson,
      getMatch: vi.fn(async () => {
        throw new Error('total outage');
      }),
    };
    const comparison = await buildComparison({
      jobIds: ['JOB-001', 'JOB-002'],
      jobs,
      candidate,
      parsedResume,
      engines: allBrokenEngines,
    });
    expect(comparison.allFailed).toBe(true);
    expect(comparison.rows.every((row) => row.status === 'failed')).toBe(true);
    expect(comparison.ranking).toEqual([]);
    expect(comparison.recommendation).toBeNull();
  });
});

describe('分数分桶', () => {
  it('按 SCORE_BUCKETS 阈值归入 high/mid/low', () => {
    expect(bucketForScore(91)).toBe('high');
    expect(bucketForScore(88)).toBe('mid');
    expect(bucketForScore(74)).toBe('low');
  });
});
