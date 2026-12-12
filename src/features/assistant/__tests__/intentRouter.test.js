// S11 意图路由纯函数测试：node 环境，不依赖 DOM/fetch；种子合法性由路由内部静态白名单判定。
import { describe, expect, it } from 'vitest';
import {
  extractJobIds,
  extractKeyword,
  extractSearchEntities,
  hasUnparsedResidual,
  routeIntent,
} from '../intentRouter';

describe('七意图代表性输入归类', () => {
  it('help：帮助指令', () => {
    const result = routeIntent('帮助');
    expect(result.intent).toBe('help');
    expect(result.reason).toBe('ok');
  });

  it('find_jobs：推荐/数据/分析关键词', () => {
    const result = routeIntent('推荐数据分析岗位');
    expect(result.intent).toBe('find_jobs');
    expect(result.reason).toBe('ok');
  });

  it('match：岗位 id + 匹配评分', () => {
    const result = routeIntent('JOB-001 匹配评分');
    expect(result.intent).toBe('match');
    expect(result.reason).toBe('ok');
    expect(result.entities.validJobIds).toEqual(['JOB-001']);
  });

  it('compare：对比词 + 两个岗位 id', () => {
    const result = routeIntent('对比 JOB-001 和 JOB-002');
    expect(result.intent).toBe('compare');
    expect(result.reason).toBe('ok');
    expect(result.entities.validJobIds).toEqual(['JOB-001', 'JOB-002']);
  });

  it('progress：投递进度关键词', () => {
    const result = routeIntent('查一下我的投递进度');
    expect(result.intent).toBe('progress');
    expect(result.reason).toBe('ok');
  });

  it('resume：简历解析关键词', () => {
    const result = routeIntent('帮我解析简历');
    expect(result.intent).toBe('resume');
    expect(result.reason).toBe('ok');
  });

  it('unknown：无任何指令关键词', () => {
    const result = routeIntent('今天天气不错');
    expect(result.intent).toBe('unknown');
    expect(result.reason).toBe('unrecognized');
  });
});

describe('岗位 id 提取、归一化与优先级', () => {
  it('兼容 JOB-001 / job-001 / JOB001 / JOB_001 四种写法并归一化', () => {
    expect(extractJobIds('JOB-001 匹配')).toEqual(['JOB-001']);
    expect(extractJobIds('job-001 匹配')).toEqual(['JOB-001']);
    expect(extractJobIds('JOB001 匹配')).toEqual(['JOB-001']);
    expect(extractJobIds('JOB_001 匹配')).toEqual(['JOB-001']);
  });

  it('多 id 按出现顺序去重', () => {
    expect(extractJobIds('对比 JOB-001 job-001 JOB-002 和 job-002')).toEqual([
      'JOB-001',
      'JOB-002',
    ]);
  });

  it('compare 与 match 同时出现且合法 id ≥2 时归 compare', () => {
    const result = routeIntent('对比 JOB-001 JOB-002 匹配评分');
    expect(result.intent).toBe('compare');
    expect(result.reason).toBe('ok');
  });

  it('find_jobs 优先级高于 match：同句命中推荐与匹配词时取 find_jobs', () => {
    const result = routeIntent('推荐 JOB-001 的匹配分析');
    expect(result.intent).toBe('find_jobs');
  });

  it('find_jobs 自由关键词剔除指令词、标点与 id 片段', () => {
    expect(extractKeyword('找岗位 数据分析 上海 JOB-001')).toBe('上海');
  });
});

describe('非法 id 与澄清分支（不抛错）', () => {
  it('match 命中不存在的种子 id 返回 job_id_not_found 澄清', () => {
    expect(() => routeIntent('JOB-999 匹配评分')).not.toThrow();
    const result = routeIntent('JOB-999 匹配评分');
    expect(result.intent).toBe('match');
    expect(result.reason).toBe('job_id_not_found');
    expect(result.entities.invalidJobIds).toEqual(['JOB-999']);
    expect(result.entities.validJobIds).toEqual([]);
  });

  it('compare 含不存在 id 时走 job_id_not_found 澄清', () => {
    const result = routeIntent('对比 JOB-001 JOB-999');
    expect(result.intent).toBe('compare');
    expect(result.reason).toBe('job_id_not_found');
  });

  it('compare 合法 id 不足 2 个返回 compare_too_few 澄清', () => {
    const result = routeIntent('对比 JOB-001');
    expect(result.intent).toBe('compare');
    expect(result.reason).toBe('compare_too_few');
  });

  it('match 关键词但缺少 id 返回 missing_job_id 澄清', () => {
    const result = routeIntent('匹配评分');
    expect(result.intent).toBe('match');
    expect(result.reason).toBe('missing_job_id');
    expect(result.entities.jobIds).toEqual([]);
  });
});

describe('空输入与噪声稳定性', () => {
  it('空字符串、纯标点、纯空白均落 unknown', () => {
    expect(routeIntent('').intent).toBe('unknown');
    expect(routeIntent('！！！？，。').intent).toBe('unknown');
    expect(routeIntent('   ').intent).toBe('unknown');
  });

  it('英文大小写不敏感：HELP 归 help', () => {
    expect(routeIntent('HELP').intent).toBe('help');
    expect(routeIntent('  help  ').intent).toBe('help');
  });

  it('中英文标点与空格噪声下路由稳定', () => {
    const noisy = routeIntent('  JOB-001，匹配评分！');
    expect(noisy.intent).toBe('match');
    expect(noisy.reason).toBe('ok');

    const lowerNoisy = routeIntent('job-001匹配，评分？');
    expect(lowerNoisy.intent).toBe('match');
    expect(lowerNoisy.entities.validJobIds).toEqual(['JOB-001']);
  });

  it('四位数字不会被截断成三位 id', () => {
    expect(extractJobIds('JOB-0011 匹配')).toEqual([]);
  });
});

describe('S51 自然语言实体抽取（不再把整句当关键词）', () => {
  it('「我想去杭州做数据分析」抽出城市与方向，关键词不含口语整句（Q1 根因）', () => {
    const entities = extractSearchEntities('我想去杭州做数据分析');
    expect(entities.cities).toEqual(['杭州']);
    expect(entities.directions).toEqual(['数据分析']);
    expect(entities.keyword).toBe('杭州 数据分析');
    expect(entities.keyword).not.toContain('我想去');
  });

  it('routeIntent 的 find_jobs 关键词即实体词，不再是整句残句', () => {
    const route = routeIntent('我想去杭州做数据分析');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('杭州 数据分析');
  });

  it('长词优先：AI 数据分析 不会被降级成通用数据分析', () => {
    expect(extractSearchEntities('上海的 AI 数据分析岗').directions).toEqual(['AI 数据分析']);
  });

  it('方向别名归一到种子 direction 同词：商业分析→BI 分析、数仓/数据仓库→数据研发', () => {
    expect(extractSearchEntities('想找商业分析的岗位').directions).toEqual(['BI 分析']);
    expect(extractSearchEntities('数据仓库方向').directions).toEqual(['数据研发']);
    expect(extractSearchEntities('数仓').directions).toEqual(['数据研发']);
  });

  it('技能词识别大小写不敏感且按出现顺序去重', () => {
    const entities = extractSearchEntities('会 SQL 和 python，sql 熟练');
    expect(entities.skills).toEqual(['SQL', 'Python']);
    expect(entities.keyword).toBe('SQL Python');
  });

  it('城市 + 方向 + 技能组合按原文顺序拼接', () => {
    expect(extractSearchEntities('杭州 数据分析 SQL').keyword).toBe('杭州 数据分析 SQL');
  });

  it('抽不到实体时返回空关键词，绝不回吐整句（由编排层回落澄清）', () => {
    const entities = extractSearchEntities('随便看看吧');
    expect(entities.keyword).toBe('');
    expect(entities.cities).toEqual([]);
    expect(entities.directions).toEqual([]);
    expect(entities.skills).toEqual([]);
  });

  it('空输入、纯标点与非字符串输入安全返回空结构', () => {
    expect(extractSearchEntities('').keyword).toBe('');
    expect(extractSearchEntities('！！！，。').keyword).toBe('');
    expect(extractSearchEntities(undefined).keyword).toBe('');
  });

  it('hasUnparsedResidual：泛泛而谈为 false，有具体但抽不到实体的诉求为 true', () => {
    expect(hasUnparsedResidual('推荐岗位')).toBe(false);
    expect(hasUnparsedResidual('帮我找个好工作')).toBe(false);
    expect(hasUnparsedResidual('随便推荐几个岗位')).toBe(true);
    expect(hasUnparsedResidual('我想去杭州做数据分析')).toBe(true);
  });
});

describe('S51 无指令词时按实体兜底路由到找岗位', () => {
  it('「杭州有什么岗位」：无指令词但有城市实体，改判 find_jobs', () => {
    const route = routeIntent('杭州有什么岗位');
    expect(route.intent).toBe('find_jobs');
    expect(route.reason).toBe('ok');
    expect(route.entities.keyword).toContain('杭州');
  });

  it('「有数据分析的岗位吗」：只有方向实体也改判 find_jobs', () => {
    const route = routeIntent('有数据分析的岗位吗');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('数据分析');
  });

  it('「我想去杭州」：句子里只有城市实体，改判 find_jobs', () => {
    const route = routeIntent('我想去杭州');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('杭州');
  });

  it('「帮我找杭州的岗位」：口语动词 + 城市，改判 find_jobs', () => {
    const route = routeIntent('帮我找杭州的岗位');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('杭州');
  });

  it('「给我推荐几个数据分析岗」：含推荐词，走原 find_jobs 且关键词为实体词', () => {
    const route = routeIntent('给我推荐几个数据分析岗');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('数据分析');
    expect(route.entities.keyword).not.toContain('给我推荐');
  });

  it('技能实体同样兜底：「会 SQL 能投什么」改判 find_jobs', () => {
    const route = routeIntent('会 SQL 能投什么');
    expect(route.intent).toBe('find_jobs');
    expect(route.entities.keyword).toBe('SQL');
  });

  it('不回归：带指令词的原意图优先级不变（简历/进度/匹配/对比/帮助）', () => {
    expect(routeIntent('帮我看看简历有什么问题').intent).toBe('resume');
    expect(routeIntent('我的投递进度').intent).toBe('progress');
    expect(routeIntent('JOB-001 匹配评分').intent).toBe('match');
    expect(routeIntent('对比 JOB-001 JOB-002').intent).toBe('compare');
    expect(routeIntent('帮助').intent).toBe('help');
  });

  it('无指令词又无实体：仍是 unknown，不被兜底吞掉', () => {
    expect(routeIntent('你好').intent).toBe('unknown');
    expect(routeIntent('今天天气不错').intent).toBe('unknown');
    expect(extractSearchEntities('你好').keyword).toBe('');
    // unknown 分支的 entities.keyword 仍是 S42 依赖的残句口径，不参与检索
    expect(routeIntent('你好').entities.keyword).toBe('你好');
  });
});
