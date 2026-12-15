// S56 真实岗位规则层引擎：证据必须可回溯到 JD 原文/简历语料，缺字段显式降级。
import { describe, expect, it } from 'vitest';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { buildCandidateCorpus } from '../../scoring/ruleEngine.js';
import {
  RULE_LAYER_ONLY,
  buildRuleInterview,
  buildRuleMatch,
  buildRulePlan,
  canonicalCohortYear,
} from '../jobEngine.js';

function makeJob(overrides = {}) {
  return {
    id: 'AJOB-rectest',
    company: '测试科技有限公司',
    title: '数据分析校招生',
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '27届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText:
      '公司：测试科技有限公司；岗位：数据分析校招生；学历要求：本科起；届别要求：27届；工作城市：杭州',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: [],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: false, label: '27届网申汇总表' },
    origin: { kind: 'remote', sourceLabel: '27届网申汇总表', deadline: '2026/12/31' },
    ...overrides,
  };
}

const candidate = {
  id: 'CAND-LOCAL-001',
  name: '陈启',
  targetDirections: ['数据分析'],
  preferredCities: ['杭州'],
  education: '本科',
  cohort: '2027 届',
  skills: ['SQL'],
  experiences: [
    {
      kind: '实习',
      name: '某零售公司',
      role: '数据分析实习生',
      period: '2026.03-2026.06',
      description: '负责经营日报',
      metrics: ['覆盖 120 家门店'],
    },
  ],
  source: { isFictional: false, label: '本机求职档案' },
};

function matchOf(job, person = candidate) {
  return buildRuleMatch({
    job,
    candidate: person,
    parsedJob: parseJobProfile(job),
    parsedResume: parseResumeFromJson(person),
  });
}

describe('canonicalCohortYear · 届别写法归一', () => {
  it('27届 与 2027 届 归一到同一年份', () => {
    expect(canonicalCohortYear('27届')).toBe('2027');
    expect(canonicalCohortYear('2027 届')).toBe('2027');
  });

  it('无法识别时返回空串，不猜测', () => {
    expect(canonicalCohortYear('')).toBe('');
    expect(canonicalCohortYear(null)).toBe('');
  });
});

describe('buildRuleMatch · 真实岗位规则层评分', () => {
  it('同届不同写法不判硬伤：D1 学历/届别/城市三项全过', () => {
    const { result } = matchOf(makeJob());
    const d1 = result.dimensions.find((dimension) => dimension.dimension === 'd1HardGate');
    expect(d1.score).toBe(100);
    expect(d1.verdict).toBe('满足');
  });

  it('异届如实判硬伤，不因写法差异放宽', () => {
    const { result } = matchOf(makeJob({ cohortRequired: '28届' }));
    const d1 = result.dimensions.find((dimension) => dimension.dimension === 'd1HardGate');
    expect(d1.verdict).toBe('硬伤');
    expect(result.decision).toBe('不建议');
  });

  it('学历未注明时学历项不计分、不判硬伤，并显式标注证据不足', () => {
    const { result } = matchOf(makeJob({ educationRequired: '未注明' }));
    const d1 = result.dimensions.find((dimension) => dimension.dimension === 'd1HardGate');
    expect(d1.verdict).not.toBe('硬伤');
    expect(d1.deductions.join('')).toContain('证据不足');
  });

  it('岗位原文没有技能要求时 D2 记 0 分证据不足，绝不拿满分冒充覆盖', () => {
    const { result } = matchOf(makeJob());
    const d2 = result.dimensions.find((dimension) => dimension.dimension === 'd2Skill');
    expect(d2.score).toBe(0);
    expect(d2.verdict).toBe('缺失');
    expect(result.evidenceStatus).toBe('insufficient');
    expect(result.layer).toBe('rule_only');
  });

  it('五维证据引用都必须是 JD 原文或简历语料的真实子串', () => {
    const job = makeJob();
    const { result } = matchOf(job);
    const corpus = buildCandidateCorpus(candidate);

    expect(result.dimensions).toHaveLength(5);
    for (const dimension of result.dimensions) {
      expect(job.jdRawText).toContain(dimension.jdQuote);
      expect(corpus).toContain(dimension.candidateQuote);
      expect(Array.isArray(dimension.deductions)).toBe(true);
    }
    expect(result.engineVersion).toBeTruthy();
    expect(result.summary).toContain('未调用语义模型');
  });

  it('返回信封固定 degraded=true 且原因可读', () => {
    const outcome = matchOf(makeJob());
    expect(outcome.degraded).toBe(true);
    expect(outcome.degradeReason).toBe(RULE_LAYER_ONLY);
  });
});

describe('buildRulePlan / buildRuleInterview · 真实岗位规则层产物', () => {
  it('方案四步结构齐全，且每一步动作都带可回溯的来源引用', () => {
    const job = makeJob();
    const parsedJob = parseJobProfile(job);
    const match = matchOf(job).result;
    const { result, degraded } = buildRulePlan({
      job,
      candidate,
      parsedJob,
      parsedResume: parseResumeFromJson(candidate),
      matchResult: match,
    });

    expect(degraded).toBe(true);
    expect(result.steps.map((step) => step.stepKey)).toEqual([
      's1HardGate',
      's2SkillGap',
      's3ExperienceRewrite',
      's4RiskFrontload',
    ]);
    for (const step of result.steps) {
      for (const item of step.items) {
        expect(typeof item.sourceQuote).toBe('string');
      }
    }
  });

  it('题单三组结构齐全，题量与分组由规则层确定性产出', () => {
    const job = makeJob();
    const { result, degraded } = buildRuleInterview({
      job,
      candidate,
      parsedJob: parseJobProfile(job),
    });

    expect(degraded).toBe(true);
    expect(result.groups.map((group) => group.groupType)).toEqual([
      'jd职责',
      '经历深挖',
      '风险压力',
    ]);
    expect(result.groups.every((group) => Array.isArray(group.questions))).toBe(true);
  });
});
