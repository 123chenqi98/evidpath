import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import {
  buildCandidateCorpus,
  buildRuleBase,
  computeTotal,
  decide,
  scoreD1,
  scoreD2,
} from '../ruleEngine.js';
import { DIMENSION_WEIGHT } from '../scoringConstants.js';

const ctx = (job) => ({
  job,
  candidate,
  parsedJob: parseJobProfile(job),
  parsedResume: parseResumeFromJson(candidate),
});

describe('规则层可复现性', () => {
  it('同一输入两次规则产物深度一致', () => {
    for (const job of jobs) {
      expect(buildRuleBase(ctx(job))).toEqual(buildRuleBase(ctx(job)));
    }
  });

  it('五维权重之和为 1，加权总分计算正确', () => {
    const weightSum = Object.values(DIMENSION_WEIGHT).reduce((a, b) => a + b, 0);
    expect(weightSum).toBeCloseTo(1, 10);

    const base = buildRuleBase(ctx(jobs[0]));
    const dimensions = [
      base.d1,
      base.d2,
      { score: 80, weight: DIMENSION_WEIGHT.d3Experience },
      base.d4,
      { score: 70, weight: DIMENSION_WEIGHT.d5RiskFit },
    ];
    const manual = Math.round(
      base.d1.score * DIMENSION_WEIGHT.d1HardGate +
        base.d2.score * DIMENSION_WEIGHT.d2Skill +
        80 * DIMENSION_WEIGHT.d3Experience +
        base.d4.score * DIMENSION_WEIGHT.d4Quantitative +
        70 * DIMENSION_WEIGHT.d5RiskFit,
    );
    expect(computeTotal(dimensions)).toBe(manual);
  });
});

describe('D1 硬门槛规则', () => {
  it('修改候选人城市后 D1 分数按预期下降 30 分', () => {
    const job = jobs[0]; // 杭州
    const before = scoreD1(job, candidate);
    const moved = { ...candidate, preferredCities: ['北京', '上海', '深圳'] };
    const after = scoreD1(job, moved);
    expect(before.score - after.score).toBe(30);
    expect(after.verdict).toBe('部分满足');
    expect(after.deductions.some((d) => d.includes('杭州'))).toBe(true);
  });

  it('学历不达标判定为硬伤，决策一票否决为不建议', () => {
    const masterJob = jobs[1]; // 硕士门槛
    const d1 = scoreD1(masterJob, candidate); // 李明本科
    expect(d1.verdict).toBe('硬伤');
    expect(decide(95, d1.verdict)).toBe('不建议');
  });

  it('决策分档边界正确', () => {
    expect(decide(90, '满足')).toBe('冲刺');
    expect(decide(70, '满足')).toBe('匹配');
    expect(decide(55, '满足')).toBe('保底');
    expect(decide(30, '满足')).toBe('不建议');
  });
});

describe('D2 技能覆盖规则', () => {
  it('覆盖率与扣分口径可解释', () => {
    const job = jobs[0];
    const parsedJob = parseJobProfile(job);
    const d2 = scoreD2(job, parsedJob, candidate);
    const required = parsedJob.requiredSkills;
    const matched = required.filter((s) => candidate.skills.includes(s)).length;
    const expected = Math.round((matched / required.length) * 85 + 15);
    expect(d2.score).toBe(expected);
    expect(d2.jdQuote).toBeTruthy();
    expect(buildCandidateCorpus(candidate)).toContain(d2.candidateQuote);
  });

  it('候选人无任何必备技能时判定缺失', () => {
    const job = jobs[3]; // Java/Scala/数仓方向
    const parsedJob = parseJobProfile(job);
    const d2 = scoreD2(job, parsedJob, { ...candidate, skills: ['不存在的技能'] });
    expect(d2.verdict).toBe('缺失');
    expect(d2.deductions.length).toBeGreaterThan(0);
  });
});
