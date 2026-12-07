import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { buildCandidateCorpus } from '../../scoring/ruleEngine.js';
import { buildInterviewRuleBase } from '../interviewEngine.js';
import { INTERVIEW_GROUPS, INTERVIEW_LIMITS } from '../planningConstants.js';

const ctxOf = (job) => ({ job, candidate, parsedJob: parseJobProfile(job) });
const allQuestions = (interview) => interview.groups.flatMap((group) => group.questions);
const candidateCorpus = buildCandidateCorpus(candidate);
const allMetrics = candidate.experiences.flatMap((exp) => exp.metrics);

describe('题单规则层可复现性', () => {
  it('同一输入两次规则产物深度一致（五岗位）', () => {
    for (const job of jobs) {
      expect(buildInterviewRuleBase(ctxOf(job))).toEqual(buildInterviewRuleBase(ctxOf(job)));
    }
  });

  it('固定输出三组且题组键顺序与常量一致', () => {
    for (const job of jobs) {
      const interview = buildInterviewRuleBase(ctxOf(job));
      expect(interview.groups.map((group) => group.groupType)).toEqual(
        INTERVIEW_GROUPS.map((group) => group.groupType),
      );
    }
  });
});

describe('题量口径', () => {
  it('JD 职责题 3–4、经历深挖题 3–4、风险压力题 1–3，且题型与题组一致', () => {
    for (const job of jobs) {
      const interview = buildInterviewRuleBase(ctxOf(job));
      const countOf = (type) => interview.groups.find((group) => group.groupType === type).questions;

      expect(countOf('jd职责').length).toBeGreaterThanOrEqual(INTERVIEW_LIMITS.jdMin);
      expect(countOf('jd职责').length).toBeLessThanOrEqual(INTERVIEW_LIMITS.jdMax);
      expect(countOf('经历深挖').length).toBeGreaterThanOrEqual(INTERVIEW_LIMITS.expMin);
      expect(countOf('经历深挖').length).toBeLessThanOrEqual(INTERVIEW_LIMITS.expMax);
      expect(countOf('风险压力').length).toBeGreaterThanOrEqual(1);
      expect(countOf('风险压力').length).toBeLessThanOrEqual(INTERVIEW_LIMITS.riskMax);

      for (const group of interview.groups) {
        expect(group.questions.every((question) => question.questionType === group.groupType)).toBe(true);
      }
    }
  });

  it('风险题 evidenceQuote 去重：同一 JD 句子不重复出题', () => {
    for (const job of jobs) {
      const interview = buildInterviewRuleBase(ctxOf(job));
      const riskQuestions = interview.groups.find((group) => group.groupType === '风险压力').questions;
      const quotes = riskQuestions.map((question) => question.evidenceQuote);
      expect(new Set(quotes).size).toBe(quotes.length);
    }
  });
});

describe('题单证据溯源与无矛盾', () => {
  it('evidenceQuote 必须是 JD 原文或候选人语料的真实子串', () => {
    for (const job of jobs) {
      const interview = buildInterviewRuleBase(ctxOf(job));
      for (const question of allQuestions(interview)) {
        const traceable =
          job.jdRawText.includes(question.evidenceQuote) || candidateCorpus.includes(question.evidenceQuote);
        expect(traceable).toBe(true);
      }
    }
  });

  it('应答要点绝不出现候选人不具备的 JD 必备技能（五岗位全量）', () => {
    for (const job of jobs) {
      const { parsedJob } = ctxOf(job);
      const missingSkills = parsedJob.requiredSkills.filter((skill) => !candidate.skills.includes(skill));
      const interview = buildInterviewRuleBase(ctxOf(job));
      for (const question of allQuestions(interview)) {
        for (const point of question.answerPoints) {
          for (const skill of missingSkills) {
            expect(point).not.toContain(skill);
          }
        }
      }
    }
  });

  it('风险题引用的交付事实全部来自候选人真实指标池，无虚构数字', () => {
    for (const job of jobs) {
      const interview = buildInterviewRuleBase(ctxOf(job));
      const riskQuestions = interview.groups.find((group) => group.groupType === '风险压力').questions;
      for (const question of riskQuestions) {
        const factLine = question.answerPoints.find((point) => point.includes('例如：'));
        if (factLine) {
          const fact = factLine.slice(factLine.indexOf('例如：') + 3);
          expect(allMetrics).toContain(fact);
        }
      }
    }
  });

  it('经历深挖题逐段对应真实经历，evidenceQuote 抬头行在语料中存在', () => {
    const job = jobs[0];
    const interview = buildInterviewRuleBase(ctxOf(job));
    const expQuestions = interview.groups.find((group) => group.groupType === '经历深挖').questions;
    for (const question of expQuestions) {
      expect(candidateCorpus).toContain(question.evidenceQuote);
      // 抬头行格式【类型】经历名｜角色｜周期，经历名可能自带引号，从抬头行解析
      const name = question.evidenceQuote.match(/】(.+?)｜/)[1];
      expect(candidate.experiences.some((exp) => exp.name === name)).toBe(true);
    }
  });
});
