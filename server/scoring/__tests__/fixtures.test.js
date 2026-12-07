import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { buildCandidateCorpus, computeTotal } from '../ruleEngine.js';
import { DIMENSION_ORDER, DIMENSION_WEIGHT, VALID_VERDICTS } from '../scoringConstants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, '../fixtures');
const candidateCorpus = buildCandidateCorpus(candidate);

describe('离线 fixture 五份 schema 与证据校验', () => {
  it('fixtures 目录恰好包含 5 份 MatchResult', () => {
    const files = fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(5);
  });

  for (const job of jobs) {
    // eslint-disable-next-line no-loop-func
    it(`${job.id} fixture 结构合法、证据为原文子串、总分可复算`, () => {
      const file = path.join(FIXTURE_DIR, `MATCH-${job.id}.json`);
      const result = JSON.parse(fs.readFileSync(file, 'utf-8'));

      expect(result.id).toBe(`MATCH-${job.id}`);
      expect(result.jobId).toBe(job.id);
      expect(result.candidateId).toBe(candidate.id);
      expect(typeof result.summary).toBe('string');
      expect(result.summary.length).toBeGreaterThan(0);
      expect(['冲刺', '匹配', '保底', '不建议']).toContain(result.decision);
      expect(Array.isArray(result.riskTags)).toBe(true);

      expect(result.dimensions).toHaveLength(5);
      expect(result.dimensions.map((d) => d.dimension)).toEqual(DIMENSION_ORDER);

      const weightSum = result.dimensions.reduce((sum, d) => sum + d.weight, 0);
      expect(weightSum).toBeCloseTo(1, 10);

      for (const d of result.dimensions) {
        expect(d.weight).toBe(DIMENSION_WEIGHT[d.dimension]);
        expect(d.score).toBeGreaterThanOrEqual(0);
        expect(d.score).toBeLessThanOrEqual(100);
        expect(VALID_VERDICTS).toContain(d.verdict);
        expect(Array.isArray(d.deductions)).toBe(true);
        // 双向证据必须是真实原文子串
        expect(job.jdRawText).toContain(d.jdQuote);
        expect(candidateCorpus).toContain(d.candidateQuote);
      }

      expect(result.totalScore).toBe(computeTotal(result.dimensions));
    });
  }
});
