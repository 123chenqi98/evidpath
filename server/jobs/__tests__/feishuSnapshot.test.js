import { describe, expect, it } from 'vitest';
import { prepareFeishuSnapshot } from '../feishuSnapshot.js';

const record = {
  record_id: 'rec_a',
  company: '测试企业',
  job_title: '管理培训生',
  city: '上海、杭州',
  recruit_type: '秋招',
  apply_url: 'https://example.com/campus',
};
const snapshot = (items) => ({ rev: 1, snapshotAt: '2026-12-13T08:00:00.000Z', items });

describe('指定飞书视图的校招快照', () => {
  it('保留真实记录和投递入口，不把未注明的学历或管理岗猜成数据分析', () => {
    const result = prepareFeishuSnapshot(snapshot([
      record,
      { ...record, record_id: 'rec_b', job_title: '数据分析师', degree: '本科起', recruit_type: '春招补招' },
      { ...record, company: '重复行' },
      { ...record, record_id: 'rec_c', recruit_type: '秋招、暑期实习' },
      { ...record, record_id: 'rec_d', apply_url: '' },
      { ...record, record_id: 'rec_e', apply_url: 'javascript:alert(1)' },
      { ...record, record_id: 'rec_f', recruit_type: '日常实习', apply_url: '' },
      { ...record, record_id: 'rec_g', recruit_type: '商赛' },
    ]));
    expect(result.catalogMode).toBe('feishu_snapshot');
    expect(result.hasMore).toBe(false);
    expect(result.items).toMatchObject([
      { id: 'AJOB-rec_a', company: '测试企业', direction: '其他', educationRequired: '未注明',
        origin: { kind: 'remote', applyUrl: 'https://example.com/campus' } },
      { id: 'AJOB-rec_b', direction: '数据分析', educationRequired: '本科', recruitType: '春招' },
      { id: 'AJOB-rec_c', recruitType: '暑期实习' },
      { id: 'AJOB-rec_f', recruitType: '日常实习', origin: { applyUrl: null } },
    ]);
  });

  it('不会把无效或空快照报告为同步成功', () => {
    expect(() => prepareFeishuSnapshot(snapshot([]))).toThrow('快照为空');
    expect(() => prepareFeishuSnapshot({ items: [record] })).toThrow('无效');
  });
});
