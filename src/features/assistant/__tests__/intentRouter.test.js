// S11 意图路由纯函数测试：node 环境，不依赖 DOM/fetch；种子合法性由路由内部静态白名单判定。
import { describe, expect, it } from 'vitest';
import { extractJobIds, extractKeyword, routeIntent } from '../intentRouter';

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
