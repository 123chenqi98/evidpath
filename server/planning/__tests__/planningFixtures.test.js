import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { buildCandidateCorpus } from '../../scoring/ruleEngine.js';
import { loadFixture as loadMatchFixture } from '../../scoring/llmClient.js';
import { buildPlanRuleBase } from '../planEngine.js';
import { buildInterviewRuleBase } from '../interviewEngine.js';
import {
  INTERVIEW_GROUPS,
  INTERVIEW_LIMITS,
  PLAN_ACTION_TYPES,
  PLAN_ENGINE_VERSION,
  PLAN_STEPS,
} from '../planningConstants.js';
import { loadPlanFixture, loadInterviewFixture } from '../planningLlmClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, '../fixtures');
const candidateCorpus = buildCandidateCorpus(candidate);

describe('planning fixture 目录契约', () => {
  it('fixtures 目录恰好包含 10 份 JSON（PLAN/INTERVIEW 各 5 份）', () => {
    const files = fs.readdirSync(FIXTURE_DIR).filter((file) => file.endsWith('.json'));
    expect(files).toHaveLength(10);
    expect(files.filter((file) => file.startsWith('PLAN-'))).toHaveLength(5);
    expect(files.filter((file) => file.startsWith('INTERVIEW-'))).toHaveLength(5);
  });
});

describe('PLAN fixture schema、溯源与新鲜度', () => {
  for (const job of jobs) {
    // eslint-disable-next-line no-loop-func
    it(`${job.id} 方案 fixture 结构合法、证据可溯源且与规则层实时产物一致`, () => {
      const parsedJob = parseJobProfile(job);
      const parsedResume = parseResumeFromJson(candidate);
      const matchResult = loadMatchFixture(job.id);
      const fixture = loadPlanFixture(job.id);

      expect(fixture.id).toBe(`PLAN-${job.id}`);
      expect(fixture.jobId).toBe(job.id);
      expect(fixture.candidateId).toBe(candidate.id);
      expect(fixture.engineVersion).toBe(PLAN_ENGINE_VERSION);
      expect(fixture.degraded).toBe(true);
      expect(fixture.steps.map((step) => step.stepKey)).toEqual(PLAN_STEPS.map((s) => s.stepKey));

      // 防陈旧：fixture 必须是当前规则层的确定性产物
      const expected = {
        ...buildPlanRuleBase({ job, candidate, parsedJob, parsedResume, matchResult }),
        degraded: true,
      };
      expect(fixture).toEqual(expected);

      const dimMap = new Map(matchResult.dimensions.map((d) => [d.dimension, d]));
      for (const step of fixture.steps) {
        expect(step.items.length).toBeGreaterThan(0);
        step.items.forEach((item, index) => {
          expect(item.priority).toBe(index + 1);
          expect(Object.values(PLAN_ACTION_TYPES)).toContain(item.actionType);
          const dim = dimMap.get(item.basisDimension);
          expect(dim).toBeDefined();
          if (item.sourceField === 'jdQuote') {
            expect(item.sourceQuote).toBe(dim.jdQuote);
          } else if (item.sourceField === 'candidateQuote') {
            expect(item.sourceQuote).toBe(dim.candidateQuote);
          } else {
            expect(dim.deductions).toContain(item.sourceQuote);
          }
        });
      }
    });
  }
});

describe('INTERVIEW fixture schema、无矛盾与新鲜度', () => {
  for (const job of jobs) {
    // eslint-disable-next-line no-loop-func
    it(`${job.id} 题单 fixture 结构合法、证据真实且与规则层实时产物一致`, () => {
      const parsedJob = parseJobProfile(job);
      const fixture = loadInterviewFixture(job.id);
      const missingSkills = parsedJob.requiredSkills.filter((skill) => !candidate.skills.includes(skill));

      expect(fixture.id).toBe(`INTERVIEW-${job.id}`);
      expect(fixture.jobId).toBe(job.id);
      expect(fixture.candidateId).toBe(candidate.id);
      expect(fixture.engineVersion).toBe(PLAN_ENGINE_VERSION);
      expect(fixture.degraded).toBe(true);
      expect(fixture.groups.map((group) => group.groupType)).toEqual(
        INTERVIEW_GROUPS.map((group) => group.groupType),
      );

      const expected = { ...buildInterviewRuleBase({ job, candidate, parsedJob }), degraded: true };
      expect(fixture).toEqual(expected);

      const countOf = (type) => fixture.groups.find((group) => group.groupType === type).questions.length;
      expect(countOf('jd职责')).toBeGreaterThanOrEqual(INTERVIEW_LIMITS.jdMin);
      expect(countOf('jd职责')).toBeLessThanOrEqual(INTERVIEW_LIMITS.jdMax);
      expect(countOf('经历深挖')).toBeGreaterThanOrEqual(INTERVIEW_LIMITS.expMin);
      expect(countOf('经历深挖')).toBeLessThanOrEqual(INTERVIEW_LIMITS.expMax);
      expect(countOf('风险压力')).toBeGreaterThanOrEqual(1);
      expect(countOf('风险压力')).toBeLessThanOrEqual(INTERVIEW_LIMITS.riskMax);

      for (const group of fixture.groups) {
        for (const question of group.questions) {
          expect(question.questionType).toBe(group.groupType);
          expect(question.answerPoints.length).toBeGreaterThanOrEqual(2);
          expect(
            job.jdRawText.includes(question.evidenceQuote) ||
              candidateCorpus.includes(question.evidenceQuote),
          ).toBe(true);
          for (const point of question.answerPoints) {
            for (const skill of missingSkills) {
              expect(point).not.toContain(skill);
            }
          }
        }
      }
    });
  }
});
