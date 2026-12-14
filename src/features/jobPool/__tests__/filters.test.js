// S29 多城市筛选修复测试：node 环境，纯函数、不触网、不碰存储。
// 沿用 jobTableModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTER,
  buildFilterOptions,
  collectCityOptions,
  filterJobs,
  splitCities,
  tokenizeKeyword,
} from '../filters';

function makeJob(overrides = {}) {
  return {
    id: 'JOB-000',
    company: '测试科技有限公司',
    title: '数据分析岗',
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: 'x'.repeat(160),
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: ['SQL'],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: true, label: '虚构校招 JD 种子' },
    ...overrides,
  };
}

describe('splitCities 城市拆分（选项与匹配共用的唯一逻辑）', () => {
  it('单城：原样返回单个原子城市', () => {
    expect(splitCities('杭州')).toEqual(['杭州']);
  });

  it('多城市整串：按顿号拆成原子城市，不再保留整串（S29 根因）', () => {
    expect(splitCities('上海、杭州、嘉兴')).toEqual(['上海', '杭州', '嘉兴']);
  });

  it('清洗：去除每段首尾空白，并兼容逗号/斜杠/分号等常见分隔符', () => {
    expect(splitCities(' 上海、 杭州 ，北京/深圳；广州 ')).toEqual([
      '上海',
      '杭州',
      '北京',
      '深圳',
      '广州',
    ]);
  });

  it('空值：空串、纯空白、纯分隔符一律返回空数组，不产生空选项', () => {
    expect(splitCities('')).toEqual([]);
    expect(splitCities('   ')).toEqual([]);
    expect(splitCities('、、，//；')).toEqual([]);
  });

  it('去重：重复城市只保留首次出现，顺序稳定', () => {
    expect(splitCities('杭州、上海、杭州、上海、北京')).toEqual(['杭州', '上海', '北京']);
  });

  it('特殊口径：全国多地/海外/境外整串原子保留，不被拆分', () => {
    expect(splitCities('全国多地')).toEqual(['全国多地']);
    expect(splitCities('海外')).toEqual(['海外']);
    expect(splitCities('境外')).toEqual(['境外']);
  });
});

describe('collectCityOptions / buildFilterOptions 城市选项', () => {
  it('跨岗位汇总：拆分后去重并保持首次出现顺序，不出现整串选项', () => {
    const options = collectCityOptions(['上海、杭州、嘉兴', '杭州、宁波', '杭州']);
    expect(options).toEqual(['上海', '杭州', '嘉兴', '宁波']);
  });

  it('空城市岗位不贡献选项；特殊口径保留为可选项', () => {
    const options = collectCityOptions(['', '   ', '全国多地', '海外']);
    expect(options).toEqual(['全国多地', '海外']);
  });

  it('buildFilterOptions.cities 输出原子城市，多城岗可被「杭州」选中且不再含整串', () => {
    const jobs = [
      makeJob({ id: 'JOB-1', city: '杭州' }),
      makeJob({ id: 'JOB-2', city: '上海、杭州、嘉兴' }),
      makeJob({ id: 'JOB-3', city: '全国多地' }),
    ];
    const { cities } = buildFilterOptions(jobs);
    expect(cities).toContain('杭州');
    expect(cities).toContain('上海');
    expect(cities).toContain('嘉兴');
    expect(cities).toContain('全国多地');
    expect(cities).not.toContain('上海、杭州、嘉兴');
    expect(cities.every((city) => typeof city === 'string')).toBe(true);
  });
});

describe('filterJobs 城市匹配（整词相等，不做模糊包含）', () => {
  it('S29 回归：多城岗「上海、杭州、嘉兴」选「杭州」仍命中，不再漏岗', () => {
    const jobs = [
      makeJob({ id: 'CETC-36', company: '中国电科36所', city: '上海、杭州、嘉兴' }),
    ];
    const hit = filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州' });
    expect(hit.map((job) => job.id)).toEqual(['CETC-36']);
  });

  it('多城岗选其中任一城市都命中（上海/嘉兴同理）', () => {
    const jobs = [makeJob({ id: 'JOB-MULTI', city: '上海、杭州、嘉兴' })];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '上海' })).toHaveLength(1);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '嘉兴' })).toHaveLength(1);
  });

  it('整词相等而非子串包含：「杭州」不命中仅含「杭州湾」的岗位', () => {
    const jobs = [makeJob({ id: 'JOB-BAY', city: '上海、杭州湾' })];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州' })).toHaveLength(0);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州湾' })).toHaveLength(1);
  });

  it('特殊口径整词匹配：选「全国多地」只命中同口径岗位，不命中具体城市岗', () => {
    const jobs = [
      makeJob({ id: 'JOB-NATION', city: '全国多地' }),
      makeJob({ id: 'JOB-CITY', city: '杭州' }),
    ];
    const hit = filterJobs(jobs, { ...EMPTY_FILTER, city: '全国多地' });
    expect(hit.map((job) => job.id)).toEqual(['JOB-NATION']);
  });

  it('单城岗精确匹配保持原行为；不在所选城市的岗位被排除', () => {
    const jobs = [makeJob({ id: 'JOB-HZ', city: '杭州' }), makeJob({ id: 'JOB-SH', city: '上海' })];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州' }).map((job) => job.id)).toEqual([
      'JOB-HZ',
    ]);
  });

  it('空城市筛选（city=""）不过滤全部返回；空城市岗位在有筛选时不臆断命中', () => {
    const jobs = [
      makeJob({ id: 'JOB-EMPTY', city: '' }),
      makeJob({ id: 'JOB-HZ', city: '杭州' }),
    ];
    expect(filterJobs(jobs, EMPTY_FILTER)).toHaveLength(2);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州' }).map((job) => job.id)).toEqual([
      'JOB-HZ',
    ]);
  });

  it('城市筛选与学历等维度仍可组合（既有契约不回归）', () => {
    const jobs = [
      makeJob({ id: 'JOB-A', city: '上海、杭州', educationRequired: '本科' }),
      makeJob({ id: 'JOB-B', city: '杭州', educationRequired: '硕士' }),
    ];
    const hit = filterJobs(jobs, { ...EMPTY_FILTER, city: '杭州', education: '硕士' });
    expect(hit.map((job) => job.id)).toEqual(['JOB-B']);
  });
});

describe('S51 关键词按空白拆分为多条件 AND 匹配', () => {
  it('实习总筛选覆盖各类实习，具体招聘类型可继续单独选择', () => {
    const jobs = [
      makeJob({ id: 'A', recruitType: '秋招' }),
      makeJob({ id: 'B', recruitType: '实习' }),
      makeJob({ id: 'C', recruitType: '日常实习' }),
      makeJob({ id: 'D', recruitType: '暑期实习' }),
    ];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, recruitType: '实习' }).map((job) => job.id)).toEqual(['B', 'C', 'D']);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, recruitType: '暑期实习' }).map((job) => job.id)).toEqual(['D']);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, recruitType: '秋招' }).map((job) => job.id)).toEqual(['A']);
  });
  it('tokenizeKeyword：按空白（含全角空格）拆分、小写、去空、去重且保持顺序', () => {
    expect(tokenizeKeyword('  杭州   数据分析 ')).toEqual(['杭州', '数据分析']);
    expect(tokenizeKeyword('SQL sql')).toEqual(['sql']);
    expect(tokenizeKeyword('杭州\u3000数据分析')).toEqual(['杭州', '数据分析']);
    expect(tokenizeKeyword('   ')).toEqual([]);
    expect(tokenizeKeyword('')).toEqual([]);
    expect(tokenizeKeyword(undefined)).toEqual([]);
  });

  it('S51 回归：「杭州 数据分析」与「数据分析 杭州」都能命中（Q2 根因）', () => {
    const jobs = [
      makeJob({
        id: 'JOB-HZ',
        company: '杭州云帆零售科技（虚构）',
        title: '数据分析校招生',
        city: '杭州',
        direction: '数据分析',
      }),
      makeJob({
        id: 'JOB-SH',
        company: '上海星槎智能科技（虚构）',
        title: 'AI 数据分析师（校招）',
        city: '上海',
        direction: 'AI 数据分析',
      }),
    ];
    expect(
      filterJobs(jobs, { ...EMPTY_FILTER, keyword: '杭州 数据分析' }).map((job) => job.id),
    ).toEqual(['JOB-HZ']);
    expect(
      filterJobs(jobs, { ...EMPTY_FILTER, keyword: '数据分析 杭州' }).map((job) => job.id),
    ).toEqual(['JOB-HZ']);
  });

  it('AND 语义：只命中其中一个关键词不算命中', () => {
    const jobs = [
      makeJob({ id: 'JOB-A', company: '杭州云帆零售科技（虚构）', requiredSkills: ['SQL'] }),
      makeJob({ id: 'JOB-B', company: '上海星槎智能科技（虚构）', city: '上海', requiredSkills: ['SQL'] }),
      makeJob({
        id: 'JOB-C',
        company: '北京麦穗金融科技（虚构）',
        requiredSkills: ['Python'],
        preferredSkills: ['Excel'],
      }),
    ];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: 'SQL 杭州' }).map((job) => job.id)).toEqual(
      ['JOB-A'],
    );
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: 'SQL Python' })).toHaveLength(0);
  });

  it('城市不用写在公司名里，也能与岗位名组合搜索真实多城记录', () => {
    const jobs = [
      makeJob({ id: 'JOB-MULTI', company: '甲公司', title: '数据分析师', direction: '数据分析', city: '上海、杭州' }),
      makeJob({ id: 'JOB-SH', company: '乙公司', title: '数据分析师', direction: '数据分析', city: '上海' }),
    ];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: '杭州 数据分析' }).map((job) => job.id)).toEqual(['JOB-MULTI']);
  });

  it('单关键词行为不变：仍按子串包含、大小写不敏感', () => {
    const jobs = [
      makeJob({ id: 'JOB-SQL', requiredSkills: ['SQL'] }),
      makeJob({ id: 'JOB-PY', requiredSkills: ['Python'] }),
    ];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: 'sql' }).map((job) => job.id)).toEqual([
      'JOB-SQL',
    ]);
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: 'SQL' }).map((job) => job.id)).toEqual([
      'JOB-SQL',
    ]);
    // 子串口径不收紧：单个「数」仍能命中标题/方向里含「数」的岗位
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: '数' })).toHaveLength(2);
  });

  it('空白关键词不过滤，且多关键词可与城市等维度叠加', () => {
    const jobs = [
      makeJob({ id: 'JOB-HZ', company: '杭州云帆零售科技（虚构）', direction: '数据分析' }),
    ];
    expect(filterJobs(jobs, { ...EMPTY_FILTER, keyword: '   ' })).toHaveLength(1);
    expect(
      filterJobs(jobs, { ...EMPTY_FILTER, keyword: '杭州 数据分析', city: '杭州' }),
    ).toHaveLength(1);
    expect(
      filterJobs(jobs, { ...EMPTY_FILTER, keyword: '杭州 数据分析', city: '上海' }),
    ).toHaveLength(0);
  });
});
