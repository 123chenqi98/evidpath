// S56 真实岗位画像派生：纯函数用例，锁死「只从原文派生、无依据即空数组」的口径。
import { describe, expect, it } from 'vitest';
import {
  JOB_PROFILE_VERSION,
  deriveJobProfile,
  summarizeProfileEvidence,
} from '../jobProfile.js';

describe('deriveJobProfile · 只从原文关键词派生', () => {
  it('只有基础字段时五个派生数组不编造任何要求', () => {
    const profile = deriveJobProfile({
      title: '外汇业务岗业务主管',
      degree: '硕士起',
      target: '27届',
      city: '北京',
      recruit_type: '秋招',
      industry: '金融业',
      company_nature: '央国企',
      note: '',
      deadline: '2026/12/31',
    });

    expect(profile.requiredSkills).toEqual([]);
    expect(profile.preferredSkills).toEqual([]);
    expect(profile.responsibilitySummary).toEqual([]);
    expect(profile.riskClues).toEqual([]);
    // 要求摘要只由结构化字段原值组成，不做语义扩写
    expect(profile.requirementSummary).toEqual([
      '学历：硕士起',
      '届别：27届',
      '招聘类型：秋招',
    ]);
  });

  it('技能词只从标题/行业/备注原文命中，绝不引入原文没有的技能', () => {
    const profile = deriveJobProfile({
      title: '数据分析师（SQL）',
      industry: '互联网',
      note: '熟练 Python，会 Tableau 优先',
    });

    expect(profile.requiredSkills).toContain('SQL');
    expect(profile.requiredSkills).toContain('Python');
    // 加分语境按「所在分句」判定：只有 Tableau 那句含「优先」
    expect(profile.preferredSkills).toEqual(['Tableau']);
    expect(profile.requiredSkills).not.toContain('机器学习');
  });

  it('职责摘要只收命中职责动词的备注分句原文', () => {
    const profile = deriveJobProfile({
      title: '数据运营',
      note: '负责经营日报；参与门店看板搭建；团队氛围好',
    });

    expect(profile.responsibilitySummary).toEqual(['负责经营日报', '参与门店看板搭建']);
  });

  it('截止时间缺失时如实标为风险线索，命中风险词典时给出原文证据', () => {
    const missingDeadline = deriveJobProfile({ title: '数据运营', deadline: '' });
    expect(missingDeadline.riskClues).toEqual([
      { keyword: '截止时间', label: '投递截止未注明', evidence: '' },
    ]);

    const withRisk = deriveJobProfile({ title: '驻场数据分析', deadline: '2026/12/31' });
    expect(withRisk.riskClues).toHaveLength(1);
    expect(withRisk.riskClues[0].label).toBe('客户驻场');
    expect(withRisk.riskClues[0].evidence).toContain('驻场');
  });

  it('纯函数可复现：同输入两次派生结果深相等，且不修改入参', () => {
    const fields = {
      title: '数据开发（Spark）',
      note: '负责数仓建设；熟悉 Flink 优先',
      deadline: '2026/12/31',
    };
    const snapshot = JSON.stringify(fields);
    const first = deriveJobProfile(fields);
    const second = deriveJobProfile(fields);

    expect(first).toEqual(second);
    expect(JSON.stringify(fields)).toBe(snapshot);
    expect(JOB_PROFILE_VERSION).toBe('job-profile/v1');
  });
});

describe('summarizeProfileEvidence · 证据充分度判定', () => {
  it('缺技能与职责时判 insufficient，并列出缺失项', () => {
    const profile = deriveJobProfile({ title: '行政岗' });
    expect(summarizeProfileEvidence(profile)).toEqual({
      status: 'insufficient',
      missing: ['技能要求', '职责描述'],
    });
  });

  it('技能与职责都有原文依据时判 sufficient', () => {
    const profile = deriveJobProfile({
      title: '数据分析师（SQL）',
      note: '负责经营分析',
    });
    expect(summarizeProfileEvidence(profile)).toEqual({ status: 'sufficient', missing: [] });
  });
});
