// S47 决策集群岗位选择器长文本压缩：纯函数测试（node 环境，无 DOM、无 IO）。
// 断言口径：下拉可见文本 ≤40 字符且可辨识；完整信息不丢；jobId 原样透传（提交给引擎的值不变）。
import { describe, expect, it } from 'vitest';
import {
  CLUSTER_OPTION_LABEL_MAX,
  buildClusterJobOptions,
  clipClusterLabel,
  formatClusterJobFullText,
  formatClusterJobLabel,
  splitJobTitleItems,
} from '../clusterConstants';

/** 报告里的真实形态：23 项岗位串，压缩前选项文本可达 199 字符 */
const LONG_TITLE_ITEMS = [
  '技术管理',
  '经营管理',
  '工程管理',
  '职能管理',
  '贸易方向',
  '财务会计',
  '人力资源',
  '法务合规',
  '供应链管理',
  '信息管理',
  '市场策划',
  '安全管理',
  '质量管理',
  '环境工程',
  '水利工程',
  '机电设备',
  '造价管理',
  '招标采购',
  '客户服务',
  '综合行政',
  '品牌运营',
  '数据分析',
  '技经管理(造价+经济评价)',
];

function remoteJob(overrides = {}) {
  return {
    id: 'AJOB-reczz28fy927Te4x',
    company: '杭州锦江集团',
    title: LONG_TITLE_ITEMS.join(','),
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: '公司：杭州锦江集团；岗位：技术管理',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: [],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: false, label: '实习面经看板' },
    origin: { kind: 'remote', sourceLabel: '实习面经看板', applyUrl: null, announcementUrl: null, deadline: null },
    ...overrides,
  };
}

function seedJob(overrides = {}) {
  return {
    id: 'JOB-001',
    company: '星河数据科技',
    title: '数据分析校招生',
    city: '上海',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: '岗位职责……',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: [],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: true, label: '虚构演示数据' },
    origin: { kind: 'seed', sourceLabel: '本地虚构种子' },
    ...overrides,
  };
}

describe('splitJobTitleItems 岗位串拆项', () => {
  it('按中英文逗号、顿号、分号拆项并去空白', () => {
    expect(splitJobTitleItems('技术管理,经营管理，工程管理、职能管理；贸易方向')).toEqual([
      '技术管理',
      '经营管理',
      '工程管理',
      '职能管理',
      '贸易方向',
    ]);
  });

  it('丢弃空项、保留首尾顺序，不切斜杠类岗位词', () => {
    expect(splitJobTitleItems(' AI/数据 分析 , , 数据研发 ')).toEqual(['AI/数据 分析', '数据研发']);
  });

  it('空标题与非字符串一律返回空数组，不抛错', () => {
    expect(splitJobTitleItems('')).toEqual([]);
    expect(splitJobTitleItems(undefined)).toEqual([]);
    expect(splitJobTitleItems(null)).toEqual([]);
  });
});

describe('clipClusterLabel 文本折叠', () => {
  it('未超长原样返回', () => {
    expect(clipClusterLabel('杭州锦江集团 · 技术管理')).toBe('杭州锦江集团 · 技术管理');
  });

  it('超长按上限折叠并以省略号收尾，输出长度不超上限', () => {
    const clipped = clipClusterLabel(LONG_TITLE_ITEMS.join(','));
    expect(clipped.length).toBe(CLUSTER_OPTION_LABEL_MAX);
    expect(clipped.endsWith('…')).toBe(true);
  });
});

describe('formatClusterJobLabel 压缩显示文本', () => {
  it('多项岗位串压缩为「公司 · 岗位首项 等 N 项」', () => {
    expect(formatClusterJobLabel(remoteJob())).toBe('杭州锦江集团 · 技术管理 等 23 项');
  });

  it('单项岗位不带「等 N 项」后缀', () => {
    expect(formatClusterJobLabel(seedJob())).toBe('星河数据科技 · 数据分析校招生');
  });

  it('公司缺失时不产生空前缀', () => {
    expect(formatClusterJobLabel(seedJob({ company: '' }))).toBe('数据分析校招生');
  });

  it('公司、标题同时缺失时给可辨识兜底文案', () => {
    expect(formatClusterJobLabel(seedJob({ company: '', title: '' }))).toBe('未命名岗位');
  });
});

describe('formatClusterJobFullText 完整信息', () => {
  it('保留完整岗位串、公司、id 与远程来源', () => {
    const fullText = formatClusterJobFullText(remoteJob());
    expect(fullText).toBe(`${LONG_TITLE_ITEMS.join(',')} · 杭州锦江集团（AJOB-reczz28fy927Te4x） · 实习面经看板`);
  });

  it('种子岗不追加来源后缀，格式与 S47 之前一致', () => {
    expect(formatClusterJobFullText(seedJob())).toBe('数据分析校招生 · 星河数据科技（JOB-001）');
  });
});

describe('buildClusterJobOptions 选项列表', () => {
  it('jobId 原样透传，压缩只影响展示文本', () => {
    const jobs = [remoteJob(), seedJob()];
    const options = buildClusterJobOptions(jobs);
    expect(options.map((option) => option.jobId)).toEqual(['AJOB-reczz28fy927Te4x', 'JOB-001']);
  });

  it('所有选项文本不超长度上限，且完整信息不丢失', () => {
    const jobs = [remoteJob(), seedJob()];
    for (const option of buildClusterJobOptions(jobs)) {
      expect(option.label.length).toBeLessThanOrEqual(CLUSTER_OPTION_LABEL_MAX);
      expect(option.label).not.toBe('');
    }
    expect(buildClusterJobOptions(jobs)[0].fullText).toContain('技经管理(造价+经济评价)');
  });

  it('同公司同首项岗位撞名时追加序号区分，仍不超长度上限', () => {
    const jobs = [
      seedJob(),
      seedJob({ id: 'JOB-006' }),
      seedJob({ id: 'JOB-007' }),
    ];
    const labels = buildClusterJobOptions(jobs).map((option) => option.label);
    expect(labels).toEqual([
      '星河数据科技 · 数据分析校招生',
      '星河数据科技 · 数据分析校招生（2）',
      '星河数据科技 · 数据分析校招生（3）',
    ]);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('长公司名撞名时序号不被折叠掉，文本依旧可辨识', () => {
    const longCompany = '中国南水北调集团中线有限公司北京分公司';
    const jobs = [seedJob({ company: longCompany }), seedJob({ company: longCompany, id: 'JOB-002' })];
    const labels = buildClusterJobOptions(jobs).map((option) => option.label);
    expect(labels[1].endsWith('（2）')).toBe(true);
    expect(labels.every((label) => label.length <= CLUSTER_OPTION_LABEL_MAX)).toBe(true);
  });

  it('空目录返回空数组，不产生占位选项', () => {
    expect(buildClusterJobOptions([])).toEqual([]);
    expect(buildClusterJobOptions(undefined)).toEqual([]);
  });
});
