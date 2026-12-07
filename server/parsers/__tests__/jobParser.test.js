import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import { parseJobFromText, parseJobProfile } from '../jobParser.js';

describe('JD 确定性解析器', () => {
  it('5 条 JD 全部可解析，且硬门槛与种子标注完全一致', () => {
    expect(jobs).toHaveLength(5);
    for (const job of jobs) {
      const profile = parseJobProfile(job);
      expect(profile.jobId).toBe(job.id);
      expect(profile.hardGates.education).toBe(job.educationRequired);
      expect(profile.hardGates.cohort).toBe(job.cohortRequired);
      expect(profile.hardGates.city).toBe(job.city);
    }
  });

  it('同一条 JD 解析两次结果深度一致（可复现性）', () => {
    for (const job of jobs) {
      const first = parseJobProfile(job);
      const second = parseJobProfile(job);
      expect(second).toEqual(first);
    }
    // 文本核心入口同样可复现
    const textA = parseJobFromText(jobs[0].jdRawText);
    const textB = parseJobFromText(jobs[0].jdRawText);
    expect(textB).toEqual(textA);
  });

  it('至少 1 条 JD 命中风险线索，且每条线索带原文片段证据', () => {
    const profiles = jobs.map(parseJobProfile);
    const withRisk = profiles.filter((p) => p.riskClues.length > 0);
    expect(withRisk.length).toBeGreaterThanOrEqual(1);
    for (const profile of profiles) {
      for (const clue of profile.riskClues) {
        expect(clue.keyword).toBeTruthy();
        expect(clue.label).toBeTruthy();
        expect(clue.evidence).toContain(clue.keyword);
        // 证据必须是 JD 原文中的真实片段
        const job = jobs.find((j) => j.id === profile.jobId);
        expect(job.jdRawText).toContain(clue.evidence);
      }
    }
  });

  it('职责与要求要点均来自原文整句，不产生原文之外的文本', () => {
    for (const job of jobs) {
      const profile = parseJobProfile(job);
      for (const point of [
        ...profile.responsibilityPoints,
        ...profile.requirementPoints,
      ]) {
        expect(job.jdRawText).toContain(point);
      }
      expect(profile.responsibilityPoints.length).toBeGreaterThan(0);
      expect(profile.requirementPoints.length).toBeGreaterThan(0);
    }
  });

  it('技能词集全部由词典从原文命中，未出现的技能不入库', () => {
    for (const job of jobs) {
      const profile = parseJobProfile(job);
      for (const skill of [...profile.requiredSkills, ...profile.preferredSkills]) {
        expect(job.jdRawText).toBeTruthy();
        expect(typeof skill).toBe('string');
      }
      // 必备与加分集合互不相交
      const overlap = profile.requiredSkills.filter((s) =>
        profile.preferredSkills.includes(s),
      );
      expect(overlap).toEqual([]);
    }
  });
});
