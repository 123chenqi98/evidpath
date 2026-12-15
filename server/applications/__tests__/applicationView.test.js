// S59b 投递视图拼装测试：GET/POST/PATCH/DELETE /api/applications 共用同一份 jobRef 拼装，
// 这里锁定 job.company 有值、目录缺失时显式 null，且不回写 Application 本体字段。
import { beforeEach, describe, expect, it } from 'vitest';
import { assembleApplicationView } from '../applicationView.js';
import { _resetMatchRegistryForTest, markMatchGenerated } from '../matchRegistry.js';

const RECORD = {
  id: 'APP-0001',
  jobId: 'JOB-001',
  candidateId: 'C-001',
  status: '待投递',
  appliedAt: null,
  updatedAt: '2026-12-15T02:00:00.000Z',
  note: '',
};

const CATALOG = [
  { id: 'JOB-001', title: '数据分析,数据研发,数据产品', company: '嘉禾科技', city: '杭州' },
];

beforeEach(() => {
  _resetMatchRegistryForTest();
});

describe('assembleApplicationView jobRef 字段', () => {
  it('目录命中时 job.company 取目录公司名，title/city 同步补齐', () => {
    const view = assembleApplicationView(RECORD, CATALOG);

    expect(view.job).toEqual({
      jobId: 'JOB-001',
      title: '数据分析,数据研发,数据产品',
      company: '嘉禾科技',
      city: '杭州',
    });
  });

  it('目录条目没有 company 时 company 显式 null，不伪造也不留 undefined', () => {
    const view = assembleApplicationView(RECORD, [{ id: 'JOB-001', title: '岗位', city: '杭州' }]);

    expect(view.job.company).toBeNull();
    expect('company' in view.job).toBe(true);
  });

  it('目录未收录该岗位时 title/company/city 一律 null', () => {
    const view = assembleApplicationView(RECORD, []);

    expect(view.job).toEqual({ jobId: 'JOB-001', title: null, company: null, city: null });
  });

  it('不改 Application 本体字段，只追加 job 嵌套对象', () => {
    const view = assembleApplicationView(RECORD, CATALOG);

    expect(view).toMatchObject(RECORD);
    expect(view.note).toBe('');
  });

  it('本进程生成过 MatchResult 才带 decision，未生成时不含该字段', () => {
    expect('decision' in assembleApplicationView(RECORD, CATALOG).job).toBe(false);

    markMatchGenerated('JOB-001', '匹配');

    expect(assembleApplicationView(RECORD, CATALOG).job.decision).toBe('匹配');
  });
});
