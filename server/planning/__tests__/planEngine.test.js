import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { loadFixture } from '../../scoring/llmClient.js';
import { buildPlanRuleBase } from '../planEngine.js';
import { PLAN_ACTION_TYPES, PLAN_STEPS } from '../planningConstants.js';

const ctxOf = (job) => ({
  job,
  candidate,
  parsedJob: parseJobProfile(job),
  parsedResume: parseResumeFromJson(candidate),
  matchResult: loadFixture(job.id),
});

const allActions = (plan) => plan.steps.flatMap((step) => step.items);

describe('方案规则层可复现性', () => {
  it('同一输入两次规则产物深度一致（五岗位）', () => {
    for (const job of jobs) {
      expect(buildPlanRuleBase(ctxOf(job))).toEqual(buildPlanRuleBase(ctxOf(job)));
    }
  });

  it('固定输出四步且步骤键顺序与常量一致', () => {
    for (const job of jobs) {
      const plan = buildPlanRuleBase(ctxOf(job));
      expect(plan.steps.map((step) => step.stepKey)).toEqual(PLAN_STEPS.map((s) => s.stepKey));
      expect(plan.steps.every((step) => step.items.length > 0)).toBe(true);
    }
  });
});

describe('方案动作证据溯源', () => {
  it('每条 sourceQuote 都能在所依据 MatchResult 维度的原字段中找到', () => {
    for (const job of jobs) {
      const { matchResult } = ctxOf(job);
      const dimMap = new Map(matchResult.dimensions.map((d) => [d.dimension, d]));
      const plan = buildPlanRuleBase(ctxOf(job));

      for (const action of allActions(plan)) {
        expect(Object.values(PLAN_ACTION_TYPES)).toContain(action.actionType);
        const dim = dimMap.get(action.basisDimension);
        expect(dim).toBeDefined();
        if (action.sourceField === 'jdQuote') {
          expect(action.sourceQuote).toBe(dim.jdQuote);
        } else if (action.sourceField === 'candidateQuote') {
          expect(action.sourceQuote).toBe(dim.candidateQuote);
        } else {
          expect(dim.deductions).toContain(action.sourceQuote);
        }
      }
    }
  });

  it('scoreLoss 等于 (100-维度分)×权重 的两位小数值', () => {
    const job = jobs[0];
    const { matchResult } = ctxOf(job);
    const dimMap = new Map(matchResult.dimensions.map((d) => [d.dimension, d]));
    const plan = buildPlanRuleBase(ctxOf(job));

    for (const action of allActions(plan)) {
      const dim = dimMap.get(action.basisDimension);
      const expected = Math.round((100 - dim.score) * dim.weight * 100) / 100;
      expect(action.scoreLoss).toBe(expected);
    }
  });

  it('每步优先级从 1 连续编号且 actionId 在步内唯一', () => {
    for (const job of jobs) {
      const plan = buildPlanRuleBase(ctxOf(job));
      for (const step of plan.steps) {
        step.items.forEach((item, index) => expect(item.priority).toBe(index + 1));
        expect(new Set(step.items.map((item) => item.actionId)).size).toBe(step.items.length);
      }
    }
  });
});

describe('方案排序语义', () => {
  it('第一/二/四步整体按 scoreLoss 降序（稳定排序）', () => {
    const flatSteps = ['s1HardGate', 's2SkillGap', 's4RiskFrontload'];
    for (const job of jobs) {
      const plan = buildPlanRuleBase(ctxOf(job));
      for (const stepKey of flatSteps) {
        const items = plan.steps.find((step) => step.stepKey === stepKey).items;
        const losses = items.map((item) => item.scoreLoss);
        expect(losses).toEqual([...losses].sort((a, b) => b - a));
      }
    }
  });

  it('第三步同一段经历的要点连续呈现且组内降序，不被其他经历打散', () => {
    for (const job of jobs) {
      const plan = buildPlanRuleBase(ctxOf(job));
      const step3 = plan.steps.find((step) => step.stepKey === 's3ExperienceRewrite');
      // 建议文案以「经历名」领写；岗位级缺口对冲项无经历名，归入其前面最近的经历组
      const rawNameOf = (item) => item.suggestion.match(/^「(.+?)」/)?.[1] ?? null;
      const resolvedNames = [];
      let currentName = '__risk_only__';
      for (const item of step3.items) {
        const raw = rawNameOf(item);
        if (raw !== null) currentName = raw;
        resolvedNames.push(currentName);
      }

      // 每个经历名只能占据一个连续下标区间
      const rangeOf = new Map();
      resolvedNames.forEach((name, index) => {
        const range = rangeOf.get(name) ?? [index, index];
        range[1] = index;
        rangeOf.set(name, range);
      });
      for (const [, [start, end]] of rangeOf) {
        expect(resolvedNames.slice(start, end + 1).every((value) => value === resolvedNames[start])).toBe(true);
        // 每个经历组内部 scoreLoss 降序
        const losses = step3.items.slice(start, end + 1).map((item) => item.scoreLoss);
        expect(losses).toEqual([...losses].sort((a, b) => b - a));
      }
    }
  });
});

describe('方案不虚构纪律（技能错位岗 JOB-004）', () => {
  it('提及候选人缺失技能的动作必须同时给出「不要虚报/改写」的禁止性指引', () => {
    const job = jobs.find((item) => item.id === 'JOB-004');
    const { parsedJob } = ctxOf(job);
    const missingSkills = parsedJob.requiredSkills.filter((skill) => !candidate.skills.includes(skill));
    expect(missingSkills.length).toBeGreaterThan(0);

    const plan = buildPlanRuleBase(ctxOf(job));
    const step2 = plan.steps.find((step) => step.stepKey === 's2SkillGap');
    for (const action of step2.items) {
      const mentionsMissing = missingSkills.some((skill) => action.suggestion.includes(skill));
      if (mentionsMissing) {
        expect(action.suggestion).toMatch(/不要在简历中虚报|不要直接把技能名改写/);
      }
    }
  });

  it('D1 硬伤岗位第一步只产出风险应对项，不出现粉饰性的可表达项', () => {
    const job = jobs.find((item) => item.id === 'JOB-002');
    const plan = buildPlanRuleBase(ctxOf(job));
    const step1 = plan.steps.find((step) => step.stepKey === 's1HardGate');
    expect(step1.items.every((item) => item.actionType === PLAN_ACTION_TYPES.risk)).toBe(true);
  });
});
