// S57 八维筛选模型测试：纯函数、不触网/存储，覆盖全部维度、迁移容错与空态文案。
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POOL_FILTER,
  buildPoolFilterOptions,
  buildPoolEmptyMessage,
  buildPoolFilterChips,
  canonicalizeNatureToken,
  filterPoolJobs,
  migratePoolFilter,
  removePoolCondition,
  splitOriginMultiValue,
} from '../jobPoolFilter';

function makeJob(overrides = {}) {
  return {
    id: 'JOB-001',
    company: '示例科技有限公司',
    title: '数据分析岗',
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    requiredSkills: ['SQL', 'Python'],
    origin: {},
    ...overrides,
  };
}

const baseJobs = [
  makeJob({ id: 'J1', company: '甲公司', city: '北京、上海', educationRequired: '本科', cohortRequired: '2027 届', recruitType: '秋招', direction: '数据分析', requiredSkills: ['SQL', 'Python'], origin: { industry: '互联网、电子商务', companyNature: '民营企业', applyUrl: 'https://example.com/a', deadline: '2027-06-30', updatedAt: '2026-12-10T00:00:00+08:00' } }),
  makeJob({ id: 'J2', company: '乙国企', city: '上海', educationRequired: '硕士', cohortRequired: '2026 届', recruitType: '暑期实习', direction: '数据研发', requiredSkills: ['Java', 'Spark'], origin: { industry: '金融', companyNature: '央国企', applyUrl: '', deadline: '招满即止', updatedAt: '2026-12-11T00:00:00+08:00' } }),
  makeJob({ id: 'J3', company: '丙外企', city: '深圳', educationRequired: '大专', cohortRequired: '不限', recruitType: '日常实习', direction: '其他', requiredSkills: ['Excel'], origin: { industry: '消费品', companyNature: '外商独资', applyUrl: 'https://example.com/c' } }),
  makeJob({ id: 'J4', company: '丁公司', city: '杭州', educationRequired: '博士', cohortRequired: '2028 届', recruitType: '春招', direction: 'BI 分析', requiredSkills: ['Tableau'], origin: { industry: '互联网', companyNature: '合资', applyUrl: 'https://example.com/d' } }),
  makeJob({ id: 'J5', company: '戊公司', city: '成都', educationRequired: '未注明', cohortRequired: '', recruitType: '实习', direction: '其他', requiredSkills: [], origin: {} }),
];

describe('migratePoolFilter 旧键容错迁移', () => {
  it('null/非对象返回完整默认状态', () => {
    expect(migratePoolFilter(null)).toEqual(DEFAULT_POOL_FILTER);
    expect(migratePoolFilter('dirty')).toEqual(DEFAULT_POOL_FILTER);
    expect(migratePoolFilter(undefined)).toEqual(DEFAULT_POOL_FILTER);
  });

  it('旧版 city 字符串迁移为 cities 数组', () => {
    const migrated = migratePoolFilter({ keyword: 'SQL', city: '杭州', education: '本科' });
    expect(migrated.cities).toEqual(['杭州']);
    expect(migrated.keyword).toBe('SQL');
    expect(migrated.education).toBe('本科');
    expect(migrated.version).toBe(2);
    expect(migrated.sort).toBe('latest');
  });

  it('新版 cities 数组去重并截断到 5 个', () => {
    const migrated = migratePoolFilter({ cities: ['北京', '北京', '上海', '深圳', '杭州', '广州', '成都'] });
    expect(migrated.cities).toEqual(['北京', '上海', '深圳', '杭州', '广州']);
  });

  it('脏枚举值回落默认，布尔字段严格识别', () => {
    const migrated = migratePoolFilter({
      education: '博士后',
      cohort: 'unknown',
      sort: 'hack',
      bachelorOnly: 'yes',
      hasApplyUrl: 1,
    });
    expect(migrated.education).toBe('');
    expect(migrated.cohort).toBe('');
    expect(migrated.sort).toBe('latest');
    expect(migrated.bachelorOnly).toBe(false);
    expect(migrated.hasApplyUrl).toBe(false);
  });

  it('缺字段补默认值，不抛错', () => {
    const migrated = migratePoolFilter({});
    expect(migrated).toEqual(DEFAULT_POOL_FILTER);
  });
});

describe('filterPoolJobs 各维度', () => {
  it('无筛选返回全部', () => {
    expect(filterPoolJobs(baseJobs, DEFAULT_POOL_FILTER)).toHaveLength(5);
  });

  it('关键词 AND：多 token 全部命中才保留', () => {
    const result = filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, keyword: 'sql python' });
    expect(result.map((j) => j.id)).toEqual(['J1']);
  });

  it('城市多选 OR，命中多城岗的任一原子城市即可', () => {
    const result = filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, cities: ['北京', '深圳'] });
    expect(result.map((j) => j.id).sort()).toEqual(['J1', 'J3']);
  });

  it('学历精确匹配（含未注明选项）', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, education: '硕士' }).map((j) => j.id)).toEqual(['J2']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, education: '未注明' }).map((j) => j.id)).toEqual(['J5']);
  });

  it('bachelorOnly 只含大专/本科，排除未注明', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, bachelorOnly: true }).map((j) => j.id).sort()).toEqual(['J1', 'J3']);
  });

  it('招聘类型：具体值精确；聚合「实习」命中所有实习子类', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, recruitType: '秋招' }).map((j) => j.id)).toEqual(['J1']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, recruitType: '实习' }).map((j) => j.id).sort()).toEqual(['J2', 'J3', 'J5']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, recruitType: '暑期实习' }).map((j) => j.id)).toEqual(['J2']);
  });

  it('方向精确匹配', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, direction: 'BI 分析' }).map((j) => j.id)).toEqual(['J4']);
  });

  it('行业按 origin.industry 拆分后精确匹配', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, industry: '互联网' }).map((j) => j.id).sort()).toEqual(['J1', 'J4']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, industry: '电子商务' }).map((j) => j.id)).toEqual(['J1']);
  });

  it('企业性质按归并口径匹配（外商独资→外企、合资→外企）', () => {
    expect(canonicalizeNatureToken('外商独资')).toBe('外企');
    expect(canonicalizeNatureToken('合资')).toBe('外企');
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, companyNature: '外企' }).map((j) => j.id).sort()).toEqual(['J3', 'J4']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, companyNature: '央国企' }).map((j) => j.id)).toEqual(['J2']);
  });

  it('仅看有投递外链', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, hasApplyUrl: true }).map((j) => j.id).sort()).toEqual(['J1', 'J3', 'J4']);
  });

  it('届别三档：27 / 不限 / 其他', () => {
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, cohort: '2027' }).map((j) => j.id)).toEqual(['J1']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, cohort: 'unlimited' }).map((j) => j.id)).toEqual(['J3']);
    expect(filterPoolJobs(baseJobs, { ...DEFAULT_POOL_FILTER, cohort: 'other' }).map((j) => j.id).sort()).toEqual(['J2', 'J4', 'J5']);
  });

  it('多维度组合为 AND', () => {
    const result = filterPoolJobs(baseJobs, {
      ...DEFAULT_POOL_FILTER,
      cities: ['上海'],
      recruitType: '实习',
      education: '硕士',
    });
    expect(result.map((j) => j.id)).toEqual(['J2']);
  });

  it('入参为 null 安全返回空数组', () => {
    expect(filterPoolJobs(null, DEFAULT_POOL_FILTER)).toEqual([]);
  });
});

describe('buildPoolFilterOptions  facets', () => {
  it('城市为原子集合并按中文排序；学历按固定序；招聘类型含大类与子类', () => {
    const options = buildPoolFilterOptions(baseJobs);
    expect(options.cities).toEqual(['北京', '成都', '杭州', '上海', '深圳']);
    expect(options.educations).toEqual(['大专', '本科', '硕士', '博士']);
    expect(options.recruitTypes).toEqual(['秋招', '春招', '实习', '日常实习', '暑期实习']);
    expect(options.directions).toEqual(expect.arrayContaining(['数据分析', '数据研发', 'BI 分析', '其他']));
  });

  it('行业与性质来自真实 origin 拆分/归并', () => {
    const options = buildPoolFilterOptions(baseJobs);
    expect(options.industries).toEqual(expect.arrayContaining(['互联网', '电子商务', '金融', '消费品']));
    expect(options.companyNatures).toEqual(expect.arrayContaining(['民企', '央国企', '外企']));
  });
});

describe('splitOriginMultiValue 清洗', () => {
  it('拆分顿号逗号并去零宽字符', () => {
    expect(splitOriginMultiValue('互联网、金融，电商;教育')).toEqual(['互联网', '金融', '电商', '教育']);
    expect(splitOriginMultiValue('互联网​、金融﻿')).toEqual(['互联网', '金融']);
    expect(splitOriginMultiValue('')).toEqual([]);
  });
});

describe('chips 与移除', () => {
  it('每个城市独立 chip，其余维度各一枚', () => {
    const filter = { ...DEFAULT_POOL_FILTER, keyword: 'SQL', cities: ['北京', '上海'], industry: '互联网', cohort: '2027' };
    const chips = buildPoolFilterChips(filter);
    expect(chips.map((c) => c.id)).toEqual(['keyword', 'city:北京', 'city:上海', 'industry', 'cohort']);
  });

  it('移除城市 chip 只删对应城市', () => {
    const filter = { ...DEFAULT_POOL_FILTER, cities: ['北京', '上海'] };
    const next = removePoolCondition(filter, 'city:北京');
    expect(next.cities).toEqual(['上海']);
    expect(filter.cities).toEqual(['北京', '上海']);
  });

  it('移除布尔/枚举条件', () => {
    const filter = { ...DEFAULT_POOL_FILTER, bachelorOnly: true, hasApplyUrl: true, sort: 'latest' };
    expect(removePoolCondition(filter, 'bachelorOnly').bachelorOnly).toBe(false);
    expect(removePoolCondition(filter, 'hasApplyUrl').hasApplyUrl).toBe(false);
  });
});

describe('buildPoolEmptyMessage 空态口径', () => {
  it('无条件时给通用文案', () => {
    expect(buildPoolEmptyMessage(DEFAULT_POOL_FILTER).title).toContain('没有可展示');
  });

  it('有条件时明确列出过窄维度', () => {
    const message = buildPoolEmptyMessage({ ...DEFAULT_POOL_FILTER, cities: ['火星'], education: '博士' });
    expect(message.title).toContain('条件过窄');
    expect(message.description).toContain('火星');
    expect(message.description).toContain('博士');
  });
});
