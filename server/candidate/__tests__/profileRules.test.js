import { describe, expect, it } from 'vitest';
import seed from '../../../data/candidate.json';
import {
  CandidateStoreError,
  buildCandidateFromParsed,
  isCandidateEdited,
  normalizeCandidatePatch,
} from '../profileRules.js';

/** 深克隆种子，避免用例间改写互相污染 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function expectError(code, fn) {
  try {
    fn();
    throw new Error('应当抛错但未抛');
  } catch (err) {
    expect(err).toBeInstanceOf(CandidateStoreError);
    expect(err.code).toBe(code);
  }
}

describe('normalizeCandidatePatch · 合法合并', () => {
  it('空 patch 返回与种子同形状的完整 Candidate 且深相等', () => {
    const result = normalizeCandidatePatch(seed, {});
    expect(result).toEqual(seed);
  });

  it('全量 patch 整体替换，trim 生效', () => {
    const body = {
      id: seed.id,
      name: '  张三  ',
      education: ' 硕士 ',
      cohort: ' 2026 届 ',
      targetDirections: ['商业分析', ' 数据运营 '],
      preferredCities: ['北京', ' 上海 '],
      skills: ['SQL', ' Python'],
      experiences: [
        {
          kind: '实习',
          name: ' 某科技公司 ',
          role: ' 数据分析实习生 ',
          period: ' 2026.06-2026.09 ',
          description: ' 负责经营分析 ',
          metrics: [' 提效 50% '],
        },
      ],
      source: { isFictional: false, label: '试图伪造来源' },
    };
    const result = normalizeCandidatePatch(seed, body);
    expect(result.name).toBe('张三');
    expect(result.education).toBe('硕士');
    expect(result.cohort).toBe('2026 届');
    expect(result.targetDirections).toEqual(['商业分析', '数据运营']);
    expect(result.preferredCities).toEqual(['北京', '上海']);
    expect(result.skills).toEqual(['SQL', 'Python']);
    expect(result.experiences[0]).toEqual({
      kind: '实习',
      name: '某科技公司',
      role: '数据分析实习生',
      period: '2026.06-2026.09',
      description: '负责经营分析',
      metrics: ['提效 50%'],
    });
    // source 服务端托管：请求体中的 source 被忽略
    expect(result.source).toEqual(seed.source);
    expect(result.id).toBe(seed.id);
  });

  it('部分 patch 只覆盖传入字段，其余回落种子', () => {
    const result = normalizeCandidatePatch(seed, { name: ' 王芳 ' });
    expect(result.name).toBe('王芳');
    expect(result.education).toBe(seed.education);
    expect(result.skills).toEqual(seed.skills);
    expect(result.experiences).toEqual(seed.experiences);
    expect(result.source).toEqual(seed.source);
  });

  it('数组字段逐项 trim、过滤空串、去重保序', () => {
    const result = normalizeCandidatePatch(seed, {
      skills: [' SQL', 'SQL', ' ', 'Python', 'Python', ''],
      targetDirections: ['数据分析', '数据分析', ' AI 数据分析 '],
      preferredCities: ['杭州', '', ' 杭州', '上海'],
    });
    expect(result.skills).toEqual(['SQL', 'Python']);
    expect(result.targetDirections).toEqual(['数据分析', 'AI 数据分析']);
    expect(result.preferredCities).toEqual(['杭州', '上海']);
  });

  it('经历 metrics 只 trim/过滤空串/保序，不去重', () => {
    const result = normalizeCandidatePatch(seed, {
      experiences: [
        {
          kind: '项目',
          name: '课程项目',
          role: '',
          period: '',
          description: '',
          metrics: [' 指标 A ', '', '指标 A', '指标 B'],
        },
      ],
    });
    expect(result.experiences[0].metrics).toEqual(['指标 A', '指标 A', '指标 B']);
  });

  it('段数允许为 0', () => {
    const result = normalizeCandidatePatch(seed, { experiences: [] });
    expect(result.experiences).toEqual([]);
  });
});

describe('normalizeCandidatePatch · 非法输入错误码', () => {
  it('id 与种子不一致抛 candidate_id_locked', () => {
    expectError('candidate_id_locked', () =>
      normalizeCandidatePatch(seed, { id: 'CAND-OTHER' }),
    );
  });

  it('请求体非对象抛 invalid_request_body', () => {
    expectError('invalid_request_body', () => normalizeCandidatePatch(seed, null));
    expectError('invalid_request_body', () => normalizeCandidatePatch(seed, 'not-object'));
  });

  it('name 空串抛 invalid_request_body', () => {
    expectError('invalid_request_body', () => normalizeCandidatePatch(seed, { name: '   ' }));
  });

  it('非法学历抛 invalid_education', () => {
    expectError('invalid_education', () =>
      normalizeCandidatePatch(seed, { education: '高中' }),
    );
  });

  it('非法经历 kind 抛 invalid_experience_kind', () => {
    expectError('invalid_experience_kind', () =>
      normalizeCandidatePatch(seed, {
        experiences: [{ kind: '兼职', name: '某组织', metrics: [] }],
      }),
    );
  });

  it('经历 name 为空抛 invalid_request_body', () => {
    expectError('invalid_request_body', () =>
      normalizeCandidatePatch(seed, {
        experiences: [{ kind: '实习', name: '  ', metrics: [] }],
      }),
    );
  });

  it('数组字段传非数组抛 invalid_request_body', () => {
    expectError('invalid_request_body', () =>
      normalizeCandidatePatch(seed, { skills: 'SQL,Python' }),
    );
    expectError('invalid_request_body', () =>
      normalizeCandidatePatch(seed, { targetDirections: null }),
    );
    expectError('invalid_request_body', () =>
      normalizeCandidatePatch(seed, { experiences: {} }),
    );
  });
});

describe('buildCandidateFromParsed · 零伪造映射', () => {
  function makeParsed(overrides = {}) {
    return {
      parserVersion: 'resume-parser/v2',
      entry: 'pdf',
      basic: {
        name: null,
        education: null,
        cohort: null,
        targetDirections: ['数据分析', '数据分析', '商业分析'],
        preferredCities: ['北京', ' ', '北京'],
      },
      skills: ['SQL', ' SQL', 'Python', ''],
      experiences: [
        {
          kind: '实习',
          name: '北京星河数据科技有限公司',
          role: '数据分析实习生',
          period: '2026.06-2026.09',
          actionWords: ['主导', '搭建'],
          metrics: ['覆盖率 100%', '覆盖率 100%'],
          toolStack: ['SQL', 'FineBI'],
        },
      ],
      ...overrides,
    };
  }

  it('null 基本字段回落空串，方向/城市/技能做 trim 去重过滤', () => {
    const result = buildCandidateFromParsed(seed, makeParsed());
    expect(result.id).toBe(seed.id);
    expect(result.source).toEqual(seed.source);
    expect(result.name).toBe('');
    expect(result.education).toBe('');
    expect(result.cohort).toBe('');
    expect(result.targetDirections).toEqual(['数据分析', '商业分析']);
    expect(result.preferredCities).toEqual(['北京']);
    expect(result.skills).toEqual(['SQL', 'Python']);
  });

  it('经历 description 固定空串，actionWords/toolStack 不进 Candidate，metrics 保序不去重', () => {
    const result = buildCandidateFromParsed(seed, makeParsed());
    const exp = result.experiences[0];
    expect(exp).toEqual({
      kind: '实习',
      name: '北京星河数据科技有限公司',
      role: '数据分析实习生',
      period: '2026.06-2026.09',
      description: '',
      metrics: ['覆盖率 100%', '覆盖率 100%'],
    });
    expect(Object.keys(exp)).not.toContain('actionWords');
    expect(Object.keys(exp)).not.toContain('toolStack');
  });

  it('确定性：同输入两次调用结果深相等', () => {
    const parsed = makeParsed();
    expect(buildCandidateFromParsed(seed, parsed)).toEqual(buildCandidateFromParsed(seed, parsed));
  });

  it('parsed 结构缺失/类型错误抛 invalid_request_body', () => {
    expectError('invalid_request_body', () => buildCandidateFromParsed(seed, null));
    expectError('invalid_request_body', () => buildCandidateFromParsed(seed, {}));
    expectError('invalid_request_body', () =>
      buildCandidateFromParsed(seed, makeParsed({ skills: null })),
    );
    expectError('invalid_request_body', () =>
      buildCandidateFromParsed(seed, makeParsed({ experiences: 'x' })),
    );
    expectError('invalid_request_body', () =>
      buildCandidateFromParsed(seed, {
        basic: { name: '张三' },
        skills: [],
        experiences: [],
      }),
    );
  });

  it('空数组合法：全空解析结果映射为段数 0 的 Candidate 草稿', () => {
    const result = buildCandidateFromParsed(seed, {
      basic: { name: '张三', targetDirections: [], preferredCities: [] },
      skills: [],
      experiences: [],
    });
    expect(result.name).toBe('张三');
    expect(result.targetDirections).toEqual([]);
    expect(result.skills).toEqual([]);
    expect(result.experiences).toEqual([]);
  });

  it('种子本身经 parseResumeFromJson 同构形态映射后仍是合法 Candidate 形状', () => {
    const parsed = {
      parserVersion: 'parser/v1',
      entry: 'json',
      basic: {
        name: seed.name,
        education: seed.education,
        cohort: seed.cohort,
        targetDirections: clone(seed.targetDirections),
        preferredCities: clone(seed.preferredCities),
      },
      skills: clone(seed.skills),
      experiences: seed.experiences.map((exp) => ({
        kind: exp.kind,
        name: exp.name,
        role: exp.role,
        period: exp.period,
        actionWords: ['负责'],
        metrics: clone(exp.metrics),
        toolStack: ['SQL'],
      })),
    };
    const result = buildCandidateFromParsed(seed, parsed);
    expect(result.id).toBe(seed.id);
    expect(result.name).toBe(seed.name);
    expect(result.experiences.every((exp) => exp.description === '')).toBe(true);
  });
});

describe('isCandidateEdited', () => {
  it('与种子深相等返回 false', () => {
    expect(isCandidateEdited(seed, clone(seed))).toBe(false);
  });

  it('改一个技能后返回 true', () => {
    const current = clone(seed);
    current.skills.push('R语言');
    expect(isCandidateEdited(seed, current)).toBe(true);
  });

  it('仅 trim 级差异规范化后不应判为已校正（规范化产物与种子同形即 false）', () => {
    const normalized = normalizeCandidatePatch(seed, { name: ` ${seed.name} ` });
    expect(isCandidateEdited(seed, normalized)).toBe(false);
  });
});
