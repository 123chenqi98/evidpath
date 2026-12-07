import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { loadSeedRecords } from '../store.js';
import { APPLICATION_STATUSES } from '../statusMachine.js';

const seed = loadSeedRecords();
const jobIds = new Set(jobs.map((job) => job.id));

function isIsoTimestamp(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

describe('applications/seed.json schema 校验', () => {
  it('包含 2–3 条虚构演示投递', () => {
    expect(Array.isArray(seed)).toBe(true);
    expect(seed.length).toBeGreaterThanOrEqual(2);
    expect(seed.length).toBeLessThanOrEqual(3);
  });

  it('id 形如 APP-000x 且全局唯一', () => {
    const ids = seed.map((item) => item.id);
    for (const id of ids) {
      expect(id).toMatch(/^APP-\d{4}$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每条记录字段齐全、类型与枚举合法', () => {
    for (const item of seed) {
      expect(Object.keys(item).sort()).toEqual(
        ['appliedAt', 'candidateId', 'id', 'jobId', 'note', 'status', 'updatedAt'].sort(),
      );
      expect(APPLICATION_STATUSES).toContain(item.status);
      expect(typeof item.note).toBe('string');
      expect(item.note.length).toBeGreaterThan(0);
      expect(isIsoTimestamp(item.updatedAt)).toBe(true);
      if (item.appliedAt !== null) {
        expect(isIsoTimestamp(item.appliedAt)).toBe(true);
      }
      // 待投递记录 appliedAt 必须为 null，其余进行态必须有投递时间
      if (item.status === '待投递') {
        expect(item.appliedAt).toBeNull();
      } else {
        expect(item.appliedAt).not.toBeNull();
      }
    }
  });

  it('全部指向李明 candidateId，且 jobId 均存在于 jobs.json', () => {
    for (const item of seed) {
      expect(item.candidateId).toBe(candidate.id);
      expect(jobIds.has(item.jobId)).toBe(true);
    }
  });

  it('同一 jobId 至多一条非终态种子记录（与重复投递口径自洽）', () => {
    const activeKeys = seed
      .filter((item) => !['Offer', '已拒绝', '已关闭'].includes(item.status))
      .map((item) => item.jobId);
    expect(new Set(activeKeys).size).toBe(activeKeys.length);
  });
});
