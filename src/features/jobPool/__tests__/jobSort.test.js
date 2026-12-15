// S57 排序模型测试：四种排序 + 缺失值稳定排尾 + 截止日期解析。
import { describe, expect, it } from 'vitest';
import { parseDeadlineOrdinal, sortJobs } from '../jobSort';

function makeJob(id, overrides = {}) {
  return {
    id,
    company: `公司${id}`,
    title: `岗位${id}`,
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    requiredSkills: [],
    origin: {},
    ...overrides,
  };
}

describe('parseDeadlineOrdinal', () => {
  it('支持多种公历写法', () => {
    expect(parseDeadlineOrdinal('2027-06-30')).toBe(20270630);
    expect(parseDeadlineOrdinal('2027/6/3')).toBe(20270603);
    expect(parseDeadlineOrdinal('2027.12.01')).toBe(20271201);
    expect(parseDeadlineOrdinal('2027年6月30日')).toBe(20270630);
  });

  it('非公历文本与缺失返回 null', () => {
    expect(parseDeadlineOrdinal('招满即止')).toBeNull();
    expect(parseDeadlineOrdinal('长期有效')).toBeNull();
    expect(parseDeadlineOrdinal('未注明')).toBeNull();
    expect(parseDeadlineOrdinal('—')).toBeNull();
    expect(parseDeadlineOrdinal('')).toBeNull();
    expect(parseDeadlineOrdinal(null)).toBeNull();
    expect(parseDeadlineOrdinal(undefined)).toBeNull();
  });

  it('非法月份/日期返回 null', () => {
    expect(parseDeadlineOrdinal('2027-13-01')).toBeNull();
    expect(parseDeadlineOrdinal('2027-02-30')).toBeNull();
  });
});

describe('sortJobs latest 最新更新', () => {
  it('按 origin.updatedAt 倒序，缺失排最后', () => {
    const jobs = [
      makeJob('J1', { origin: { updatedAt: '2026-12-01T00:00:00.000+08:00' } }),
      makeJob('J2', { origin: { updatedAt: '2026-12-11T00:00:00.000+08:00' } }),
      makeJob('J3', { origin: {} }),
      makeJob('J4', { origin: { updatedAt: '2026-12-05T00:00:00.000+08:00' } }),
    ];
    expect(sortJobs(jobs, 'latest').map((j) => j.id)).toEqual(['J2', 'J4', 'J1', 'J3']);
  });

  it('不修改入参数组', () => {
    const jobs = [makeJob('J1'), makeJob('J2')];
    const snapshot = jobs.map((j) => j.id);
    sortJobs(jobs, 'latest');
    expect(jobs.map((j) => j.id)).toEqual(snapshot);
  });
});

describe('sortJobs educationAsc 学历从低到高', () => {
  it('大专 < 本科 < 硕士 < 博士，未注明排最后', () => {
    const jobs = [
      makeJob('P', { educationRequired: '博士' }),
      makeJob('U', { educationRequired: '未注明' }),
      makeJob('Z', { educationRequired: '大专' }),
      makeJob('S', { educationRequired: '硕士' }),
      makeJob('B', { educationRequired: '本科' }),
    ];
    expect(sortJobs(jobs, 'educationAsc').map((j) => j.id)).toEqual(['Z', 'B', 'S', 'P', 'U']);
  });
});

describe('sortJobs companyName 公司名', () => {
  it('按中文本地化排序', () => {
    const jobs = [
      makeJob('A', { company: '阿里巴巴' }),
      makeJob('B', { company: '腾讯' }),
      makeJob('C', { company: '字节跳动' }),
    ];
    const sorted = sortJobs(jobs, 'companyName').map((j) => j.company);
    expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')));
  });

  it('同公司按 id 稳定排序', () => {
    const jobs = [makeJob('J2', { company: '同公司' }), makeJob('J1', { company: '同公司' })];
    expect(sortJobs(jobs, 'companyName').map((j) => j.id)).toEqual(['J1', 'J2']);
  });
});

describe('sortJobs deadlineNear 截止近到远', () => {
  it('可解析日期升序，不可解析/缺失排最后', () => {
    const jobs = [
      makeJob('FAR', { origin: { deadline: '2027-09-01' } }),
      makeJob('NEAR', { origin: { deadline: '2027-03-01' } }),
      makeJob('ROLLING', { origin: { deadline: '招满即止' } }),
      makeJob('MID', { origin: { deadline: '2027-06-01' } }),
      makeJob('NONE', { origin: {} }),
    ];
    expect(sortJobs(jobs, 'deadlineNear').map((j) => j.id)).toEqual([
      'NEAR',
      'MID',
      'FAR',
      'NONE',
      'ROLLING',
    ]);
  });
});

describe('sortJobs 兜底', () => {
  it('未知排序键按最新更新处理；空/非法入参返回空数组', () => {
    expect(sortJobs([], 'latest')).toEqual([]);
    expect(sortJobs(null, 'latest')).toEqual([]);
    const jobs = [makeJob('J1')];
    expect(sortJobs(jobs, 'not-a-key')).toHaveLength(1);
  });
});
