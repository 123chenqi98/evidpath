// S58 通用岗位选择器纯函数测试：node 环境、无 React 渲染，不触碰 DOM/fetch/storage。
import { describe, expect, it } from 'vitest';
import {
  EMPTY_PICKER_FILTER,
  PICKER_PAGE_SIZE,
  PICKER_RECENT_LIMIT,
  PICKER_SELECTION_MAX,
  buildPickerOptions,
  filterPickerJobs,
  formatJobTitleSummary,
  formatPickerJobSummary,
  mergeRecentJobIds,
  paginatePickerJobs,
  removePickerDraft,
  toggleIdInList,
  togglePickerDraft,
} from '../jobPickerModel';

function makeJob(overrides = {}) {
  return {
    id: 'AJOB-001',
    company: '字节跳动',
    title: '数据分析师、数据工程师、数据产品经理',
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: 'JD 原文',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: ['SQL', 'Python'],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: false, label: '27届网申汇总表' },
    origin: {
      kind: 'remote',
      sourceLabel: '27届网申汇总表',
      applyUrl: 'https://example.com/apply/1',
      deadline: '2099/01/01',
      industry: '互联网',
      companyNature: '民企',
    },
    ...overrides,
  };
}

const JOBS = [
  makeJob(),
  makeJob({
    id: 'AJOB-002',
    company: '杭州云帆零售',
    title: '供应链管培生',
    city: '上海、杭州',
    educationRequired: '硕士',
    direction: '供应链',
    recruitType: '日常实习',
    requiredSkills: ['Excel'],
    origin: {
      kind: 'remote',
      sourceLabel: '27届网申汇总表',
      applyUrl: null,
      deadline: '2099/06/30',
      industry: '零售',
      companyNature: '民企',
    },
  }),
  makeJob({
    id: 'JOB-001',
    company: '前端科技（虚构）',
    title: '前端开发工程师',
    city: '深圳',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '前端',
    recruitType: '春招',
    requiredSkills: ['TypeScript'],
    origin: { kind: 'seed', sourceLabel: '本地测试种子' },
  }),
];

function filterOf(overrides = {}) {
  return { ...EMPTY_PICKER_FILTER, ...overrides };
}

describe('filterPickerJobs 关键词', () => {
  it('按公司名命中', () => {
    const result = filterPickerJobs(JOBS, filterOf({ keyword: '字节' }));
    expect(result.map((job) => job.id)).toEqual(['AJOB-001']);
  });

  it('按岗位名命中', () => {
    const result = filterPickerJobs(JOBS, filterOf({ keyword: '供应链' }));
    expect(result.map((job) => job.id)).toEqual(['AJOB-002']);
  });

  it('空格分隔多关键词按 AND 匹配', () => {
    expect(filterPickerJobs(JOBS, filterOf({ keyword: '数据 工程师' })).map((job) => job.id)).toEqual([
      'AJOB-001',
    ]);
    expect(filterPickerJobs(JOBS, filterOf({ keyword: '数据 供应链' }))).toEqual([]);
  });

  it('空关键词返回目录原顺序全量', () => {
    expect(filterPickerJobs(JOBS, filterOf()).map((job) => job.id)).toEqual([
      'AJOB-001',
      'AJOB-002',
      'JOB-001',
    ]);
  });
});

describe('filterPickerJobs 四个快筛', () => {
  it('城市：多城岗位按原子城市整词命中', () => {
    expect(filterPickerJobs(JOBS, filterOf({ city: '杭州' })).map((job) => job.id)).toEqual([
      'AJOB-002',
    ]);
    expect(filterPickerJobs(JOBS, filterOf({ city: '深圳' })).map((job) => job.id)).toEqual([
      'JOB-001',
    ]);
  });

  it('学历：精确匹配', () => {
    expect(filterPickerJobs(JOBS, filterOf({ education: '硕士' })).map((job) => job.id)).toEqual([
      'AJOB-002',
    ]);
    expect(filterPickerJobs(JOBS, filterOf({ education: '本科' })).map((job) => job.id)).toEqual([
      'AJOB-001',
      'JOB-001',
    ]);
  });

  it('招聘类型：选「实习」聚合命中所有实习子类', () => {
    expect(filterPickerJobs(JOBS, filterOf({ recruitType: '实习' })).map((job) => job.id)).toEqual([
      'AJOB-002',
    ]);
    expect(filterPickerJobs(JOBS, filterOf({ recruitType: '秋招' })).map((job) => job.id)).toEqual([
      'AJOB-001',
    ]);
  });

  it('方向：精确匹配', () => {
    expect(filterPickerJobs(JOBS, filterOf({ direction: '前端' })).map((job) => job.id)).toEqual([
      'JOB-001',
    ]);
  });

  it('多个快筛按 AND 组合', () => {
    expect(
      filterPickerJobs(JOBS, filterOf({ city: '北京', education: '本科', direction: '数据分析' })).map(
        (job) => job.id,
      ),
    ).toEqual(['AJOB-001']);
    expect(filterPickerJobs(JOBS, filterOf({ city: '北京', education: '硕士' }))).toEqual([]);
  });
});

describe('buildPickerOptions 四个快筛选项', () => {
  it('城市/学历/类型/方向均来自真实目录且去重', () => {
    const options = buildPickerOptions(JOBS);
    expect(options.cities).toEqual(['上海', '北京', '杭州', '深圳'].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')));
    expect(options.educations).toEqual(['本科', '硕士']);
    expect(options.recruitTypes).toEqual(['秋招', '春招', '实习', '日常实习']);
    expect(options.directions).toContain('数据分析');
    expect(options.directions).toContain('供应链');
    expect(options.directions).toContain('前端');
  });
});

describe('paginatePickerJobs 分页', () => {
  const many = Array.from({ length: 120 }, (_, index) => makeJob({ id: `AJOB-${index}` }));

  it('默认每页 50 条，总页数按向上取整', () => {
    const page = paginatePickerJobs(many, 1);
    expect(page.pageSize).toBe(PICKER_PAGE_SIZE);
    expect(page.total).toBe(120);
    expect(page.totalPages).toBe(3);
    expect(page.items).toHaveLength(50);
    expect(page.items[0].id).toBe('AJOB-0');
    expect(page.items[49].id).toBe('AJOB-49');
  });

  it('末页只返回剩余条目', () => {
    const page = paginatePickerJobs(many, 3);
    expect(page.items).toHaveLength(20);
    expect(page.items[0].id).toBe('AJOB-100');
  });

  it('NaN/负数/零回落第 1 页，Infinity/超大值钳制到末页', () => {
    expect(paginatePickerJobs(many, Number.NaN).page).toBe(1);
    expect(paginatePickerJobs(many, -3).page).toBe(1);
    expect(paginatePickerJobs(many, 0).page).toBe(1);
    expect(paginatePickerJobs(many, Number.POSITIVE_INFINITY).page).toBe(3);
    expect(paginatePickerJobs(many, 9999).page).toBe(3);
  });

  it('空目录安全返回第 1 页空切片', () => {
    const page = paginatePickerJobs([], 1);
    expect(page.items).toEqual([]);
    expect(page.totalPages).toBe(1);
    expect(page.total).toBe(0);
  });
});

describe('mergeRecentJobIds 最近选择', () => {
  it('本次选择排最前，历史选择依次后移且去重', () => {
    expect(mergeRecentJobIds(['A', 'B', 'C'], ['C', 'D'])).toEqual(['C', 'D', 'A', 'B']);
  });

  it('最多保留 5 个，超出截断', () => {
    expect(mergeRecentJobIds(['A', 'B', 'C', 'D', 'E'], ['F'])).toEqual([
      'F',
      'A',
      'B',
      'C',
      'D',
    ]);
    expect(PICKER_RECENT_LIMIT).toBe(5);
  });

  it('重复与空值不写入', () => {
    expect(mergeRecentJobIds(['A', 'A'], ['A', '', null, 'B'])).toEqual(['A', 'B']);
  });

  it('非数组输入安全返回空数组', () => {
    expect(mergeRecentJobIds(null, null)).toEqual([]);
  });
});

describe('togglePickerDraft 多选上限与去重', () => {
  it('未选岗位加入，重复输入先去重', () => {
    expect(togglePickerDraft(['A', 'A', 'B'], 'C', PICKER_SELECTION_MAX)).toEqual(['A', 'B', 'C']);
  });

  it('已选岗位再次切换则移除', () => {
    expect(togglePickerDraft(['A', 'B'], 'A', PICKER_SELECTION_MAX)).toEqual(['B']);
  });

  it('达到 5 个上限后拒绝新增，但仍可移除', () => {
    const five = ['A', 'B', 'C', 'D', 'E'];
    expect(togglePickerDraft(five, 'F', PICKER_SELECTION_MAX)).toEqual(five);
    expect(togglePickerDraft(five, 'C', PICKER_SELECTION_MAX)).toEqual(['A', 'B', 'D', 'E']);
  });

  it('单个移除只影响目标 id', () => {
    expect(removePickerDraft(['A', 'B', 'C'], 'B')).toEqual(['A', 'C']);
  });

  it('收藏开关返回新数组且可取消', () => {
    expect(toggleIdInList([], 'A')).toEqual(['A']);
    expect(toggleIdInList(['A'], 'A')).toEqual([]);
  });
});

describe('岗位文本压缩', () => {
  it('多个职位压缩为「首个职位名 等 N 项」', () => {
    expect(formatJobTitleSummary('数据分析师', 3)).toBe('数据分析师 等 3 项');
    expect(formatJobTitleSummary('前端开发工程师', 1)).toBe('前端开发工程师');
    expect(formatJobTitleSummary('', 2)).toBe('未命名职位');
  });

  it('选岗条文案为 公司 · 职位首项 等 N 项 · 城市 · 学历', () => {
    expect(formatPickerJobSummary(JOBS[0])).toBe('字节跳动 · 数据分析师 等 3 项 · 北京 · 本科');
    expect(formatPickerJobSummary(null)).toBe('搜索并选择岗位');
  });
});
