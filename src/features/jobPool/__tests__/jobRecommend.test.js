// S57 通用推荐模型测试：四组口径、每组上限、空组隐藏、方向无关性。
import { describe, expect, it } from 'vitest';
import { RECOMMEND_LIMIT, buildGeneralRecommendations, buildRecommendCard } from '../jobRecommend';

function makeJob(id, overrides = {}) {
  return {
    id,
    company: `公司${id}`,
    title: `职位甲,职位乙,职位丙`,
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    requiredSkills: [],
    origin: { updatedAt: '2026-12-11T00:00:00+08:00' },
    ...overrides,
  };
}

describe('buildRecommendCard 标题压缩', () => {
  it('首项 + 总数，截止缺失显未注明', () => {
    const card = buildRecommendCard(makeJob('J1', { title: '算法工程师,数据工程师,分析师', origin: {} }));
    expect(card.headline).toBe('算法工程师');
    expect(card.titleCount).toBe(3);
    expect(card.deadline).toBe('未注明');
    expect(card.applyUrl).toBeNull();
  });

  it('单职位不带「等 N 项」语义但总数为 1', () => {
    const card = buildRecommendCard(makeJob('J1', { title: '唯一岗位' }));
    expect(card.headline).toBe('唯一岗位');
    expect(card.titleCount).toBe(1);
  });
});

describe('buildGeneralRecommendations 四组口径', () => {
  it('最新更新组按时间倒序且不超过 6 条', () => {
    const jobs = Array.from({ length: 10 }, (_, i) => makeJob(`J${i + 1}`, {
      origin: { updatedAt: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00+08:00` },
    }));
    const model = buildGeneralRecommendations(jobs);
    expect(model.latest).toHaveLength(RECOMMEND_LIMIT);
    expect(model.latest[0].id).toBe('J10');
  });

  it('本科可投组只含大专/本科', () => {
    const jobs = [
      makeJob('J1', { educationRequired: '大专' }),
      makeJob('J2', { educationRequired: '本科' }),
      makeJob('J3', { educationRequired: '硕士' }),
      makeJob('J4', { educationRequired: '博士' }),
      makeJob('J5', { educationRequired: '未注明' }),
    ];
    const model = buildGeneralRecommendations(jobs);
    expect(model.bachelor.map((c) => c.id).sort()).toEqual(['J1', 'J2']);
  });

  it('实习组覆盖所有含实习的招聘类型', () => {
    const jobs = [
      makeJob('J1', { recruitType: '日常实习' }),
      makeJob('J2', { recruitType: '暑期实习' }),
      makeJob('J3', { recruitType: '秋招' }),
      makeJob('J4', { recruitType: '实习' }),
    ];
    const model = buildGeneralRecommendations(jobs);
    expect(model.internship.map((c) => c.id).sort()).toEqual(['J1', 'J2', 'J4']);
  });

  it('热门城市轨道固定四城且每组 ≤6，无数据城市整组缺失', () => {
    const jobs = [
      ...Array.from({ length: 8 }, (_, i) => makeJob(`BJ${i}`, { city: '北京' })),
      makeJob('SH1', { city: '上海' }),
      makeJob('GZ1', { city: '广州' }),
    ];
    const model = buildGeneralRecommendations(jobs);
    expect(model.hotCityLanes.map((lane) => lane.city)).toEqual(['北京', '上海']);
    const beijing = model.hotCityLanes.find((lane) => lane.city === '北京');
    expect(beijing.cards).toHaveLength(6);
  });

  it('多城市岗可进入对应热门城市轨道', () => {
    const model = buildGeneralRecommendations([makeJob('J1', { city: '北京、杭州' })]);
    const cities = model.hotCityLanes.map((lane) => lane.city);
    expect(cities).toContain('北京');
    expect(cities).toContain('杭州');
  });

  it('空输入四组均为空，不抛错', () => {
    const model = buildGeneralRecommendations([]);
    expect(model.latest).toEqual([]);
    expect(model.bachelor).toEqual([]);
    expect(model.internship).toEqual([]);
    expect(model.hotCityLanes).toEqual([]);
  });

  it('方向无关性：改变 direction 分布不影响推荐结果', () => {
    const jobs = Array.from({ length: 12 }, (_, i) => makeJob(`J${i + 1}`, {
      direction: i % 2 === 0 ? '数据分析' : '数据研发',
      city: ['北京', '上海', '深圳', '杭州'][i % 4],
      educationRequired: ['大专', '本科', '硕士'][i % 3],
      recruitType: i % 3 === 0 ? '日常实习' : '秋招',
    }));
    const withDirection = buildGeneralRecommendations(jobs);
    const reDirectioned = jobs.map((job) => ({ ...job, direction: job.direction === '数据分析' ? 'BI 分析' : '其他' }));
    const withoutDirection = buildGeneralRecommendations(reDirectioned);
    expect(withoutDirection).toEqual(withDirection);
  });
});
