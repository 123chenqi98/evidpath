// S20 简历差距模型纯逻辑测试：node 环境、无 React 渲染、不触网不碰 storage；
// 沿用 workbenchModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  GAP_SCORE_THRESHOLD,
  buildResumeSheet,
  deriveGapReport,
  isGapSelectableJob,
} from '../resumeGapModel';

// ---- 合成数据工厂：精确控制 verdict/score 与证据文本 ----
function dim(overrides = {}) {
  return {
    dimension: 'd1HardGate',
    score: 80,
    weight: 0.2,
    layer: 'rule',
    rationale: '测试口径说明',
    jdQuote: 'JD 要求本科及以上',
    candidateQuote: '简历事实：本科',
    verdict: '满足',
    deductions: [],
    ...overrides,
  };
}

function matchResult(overrides = {}) {
  return {
    id: 'MATCH-JOB-001',
    jobId: 'JOB-001',
    candidateId: 'CAND-001',
    dimensions: [],
    totalScore: 80,
    riskTags: [],
    decision: '匹配',
    summary: '测试结论',
    ...overrides,
  };
}

function candidate(overrides = {}) {
  return {
    id: 'CAND-001',
    name: '李明',
    education: '本科',
    cohort: '2027 届',
    targetDirections: ['数据分析'],
    preferredCities: ['杭州'],
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '实习',
        name: '某科技公司',
        role: '数据实习生',
        period: '2026.06–2026.09',
        description: '负责经营数据分析',
        metrics: ['转化率提升 12%'],
      },
    ],
    source: 'fictional_seed',
    ...overrides,
  };
}

describe('deriveGapReport 差距报告推导', () => {
  it('全维 ≥70 且无硬伤/缺失：gapCount=0，strongest 为最高分维度', () => {
    const match = matchResult({
      dimensions: [
        dim({ dimension: 'd1HardGate', score: 75 }),
        dim({ dimension: 'd2Skill', score: 90 }),
        dim({ dimension: 'd3Experience', score: 80 }),
      ],
    });

    const report = deriveGapReport(match);

    expect(report.gapCount).toBe(0);
    expect(report.items.every((item) => item.severity === 'ok')).toBe(true);
    expect(report.strongest).not.toBeNull();
    expect(report.strongest.dimension).toBe('d2Skill');
    expect(report.strongest.score).toBe(90);
  });

  it('verdict=硬伤 判 hard 并计入 gapCount', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [dim({ dimension: 'd1HardGate', score: 55, verdict: '硬伤' })],
      }),
    );

    expect(report.items[0].severity).toBe('hard');
    expect(report.gapCount).toBe(1);
  });

  it('verdict=缺失 判 hard 并计入 gapCount', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [dim({ dimension: 'd2Skill', score: 40, verdict: '缺失' })],
      }),
    );

    expect(report.items[0].severity).toBe('hard');
    expect(report.gapCount).toBe(1);
  });

  it('score=65 且 verdict=部分满足 判 weak 并计入 gapCount', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [dim({ dimension: 'd3Experience', score: 65, verdict: '部分满足' })],
      }),
    );

    expect(report.items[0].severity).toBe('weak');
    expect(report.gapCount).toBe(1);
  });

  it('边界 score=70 不得判 weak（等于阈值不计缺口）', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [dim({ dimension: 'd4Quantitative', score: GAP_SCORE_THRESHOLD, verdict: '部分满足' })],
      }),
    );

    expect(report.items[0].severity).toBe('ok');
    expect(report.gapCount).toBe(0);
  });

  it('排序：hard→weak→ok，组内符合 DIMENSION_ORDER', () => {
    const match = matchResult({
      dimensions: [
        dim({ dimension: 'd5RiskFit', score: 30, verdict: '硬伤' }),
        dim({ dimension: 'd1HardGate', score: 35, verdict: '缺失' }),
        dim({ dimension: 'd3Experience', score: 65, verdict: '部分满足' }),
        dim({ dimension: 'd2Skill', score: 60, verdict: '部分满足' }),
        dim({ dimension: 'd4Quantitative', score: 88, verdict: '满足' }),
      ],
    });

    const report = deriveGapReport(match);

    expect(report.items.map((item) => item.dimension)).toEqual([
      'd1HardGate',
      'd5RiskFit',
      'd2Skill',
      'd3Experience',
      'd4Quantitative',
    ]);
    expect(report.items.map((item) => item.severity)).toEqual([
      'hard',
      'hard',
      'weak',
      'weak',
      'ok',
    ]);
  });

  it('suggestion 确定性：同输入两次调用 deep equal，hard/weak 模板文案非空', () => {
    const match = matchResult({
      dimensions: [
        dim({ dimension: 'd2Skill', score: 35, verdict: '缺失' }),
        dim({ dimension: 'd3Experience', score: 62, verdict: '部分满足' }),
        dim({ dimension: 'd4Quantitative', score: 90, verdict: '满足' }),
      ],
    });

    const first = deriveGapReport(match);
    const second = deriveGapReport(match);

    expect(second).toEqual(first);
    const hardItem = first.items.find((item) => item.severity === 'hard');
    const weakItem = first.items.find((item) => item.severity === 'weak');
    expect(typeof hardItem.suggestion).toBe('string');
    expect(hardItem.suggestion.length).toBeGreaterThan(0);
    expect(typeof weakItem.suggestion).toBe('string');
    expect(weakItem.suggestion.length).toBeGreaterThan(0);
  });

  it('证据透传：jdQuote/candidateQuote/deductions 与入参逐字一致', () => {
    const deductions = ['必备技能 SQL 未命中', '近义映射无可用项'];
    const report = deriveGapReport(
      matchResult({
        dimensions: [
          dim({
            dimension: 'd2Skill',
            jdQuote: 'JD 原文：熟练掌握 SQL',
            candidateQuote: '简历原文：掌握 Excel',
            deductions,
          }),
        ],
      }),
    );

    const item = report.items[0];
    expect(item.jdQuote).toBe('JD 原文：熟练掌握 SQL');
    expect(item.candidateQuote).toBe('简历原文：掌握 Excel');
    expect(item.deductions).toEqual(deductions);
  });

  it('非法分数安全：score=NaN 不抛错、按 ok 兜底且报告无 NaN', () => {
    const report = deriveGapReport(
      matchResult({
        totalScore: Number.NaN,
        dimensions: [dim({ dimension: 'd1HardGate', score: Number.NaN, verdict: '满足' })],
      }),
    );

    expect(report.items[0].severity).toBe('ok');
    expect(Number.isNaN(report.items[0].score)).toBe(false);
    expect(Number.isNaN(report.totalScore)).toBe(false);
    expect(JSON.stringify(report)).not.toContain('null');
  });

  it('非法分数安全：score=undefined 不抛错、按 ok 兜底且报告无 NaN', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [dim({ dimension: 'd1HardGate', score: undefined, verdict: '满足' })],
      }),
    );

    expect(report.items[0].severity).toBe('ok');
    expect(report.items[0].score).toBe(0);
    expect(Number.isNaN(report.items[0].score)).toBe(false);
  });

  it('无 ok 项时 strongest 为 null', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [
          dim({ dimension: 'd1HardGate', score: 40, verdict: '缺失' }),
          dim({ dimension: 'd2Skill', score: 65, verdict: '部分满足' }),
        ],
      }),
    );

    expect(report.strongest).toBeNull();
    expect(report.gapCount).toBe(2);
  });

  it('strongest 平分时取 DIMENSION_ORDER 靠前者', () => {
    const report = deriveGapReport(
      matchResult({
        dimensions: [
          dim({ dimension: 'd3Experience', score: 88, verdict: '满足' }),
          dim({ dimension: 'd2Skill', score: 88, verdict: '满足' }),
        ],
      }),
    );

    expect(report.strongest.dimension).toBe('d2Skill');
  });

  it('totalScore 非有限数安全归一为 0，jobId/decision 原样透传', () => {
    const report = deriveGapReport(
      matchResult({ jobId: 'JOB-007', decision: '保底', totalScore: undefined }),
    );

    expect(report.jobId).toBe('JOB-007');
    expect(report.decision).toBe('保底');
    expect(report.totalScore).toBe(0);
  });
});

describe('buildResumeSheet 打印稿视图模型', () => {
  it('完整字段映射：姓名/四行基本信息/技能/经历结构正确', () => {
    const sheet = buildResumeSheet(candidate());

    expect(sheet.name).toBe('李明');
    expect(sheet.metaLines).toEqual([
      '学历：本科',
      '届别：2027 届',
      '目标方向：数据分析',
      '偏好城市：杭州',
    ]);
    expect(sheet.skills).toEqual(['SQL', 'Python']);
    expect(sheet.experiences).toHaveLength(1);
    expect(sheet.experiences[0].heading).toBe('实习 · 某科技公司');
    expect(sheet.experiences[0].rolePeriod).toBe('数据实习生 · 2026.06–2026.09');
    expect(sheet.experiences[0].description).toBe('负责经营数据分析');
    expect(sheet.experiences[0].metrics).toEqual(['转化率提升 12%']);
  });

  it('空 skills/空 experiences/空 description 与缺项一律兜底，输出无 undefined/null 字符串', () => {
    const sheet = buildResumeSheet(
      candidate({
        name: '   ',
        education: '',
        cohort: '',
        targetDirections: [],
        preferredCities: [],
        skills: [],
        experiences: [
          { kind: '项目', name: '', role: '', period: '', description: '', metrics: [] },
        ],
      }),
    );

    expect(sheet.name).toBe('—');
    expect(sheet.metaLines).toEqual([
      '学历：—',
      '届别：—',
      '目标方向：—',
      '偏好城市：—',
    ]);
    expect(sheet.skills).toEqual([]);
    expect(sheet.experiences[0].heading).toBe('项目 · —');
    expect(sheet.experiences[0].rolePeriod).toBe('—');
    expect(sheet.experiences[0].description).toBe('—');
    expect(sheet.experiences[0].metrics).toEqual([]);
    expect(JSON.stringify(sheet)).not.toContain('undefined');
    expect(JSON.stringify(sheet)).not.toContain('null');
  });

  it('纯映射不可变：调用前后入参深相等，不修改任何入参字段', () => {
    const profile = candidate();
    const snapshot = JSON.stringify(profile);

    buildResumeSheet(profile);

    expect(JSON.stringify(profile)).toBe(snapshot);
  });
});

describe('isGapSelectableJob 引擎可选岗判定', () => {
  it('origin 缺失 / kind=seed / kind=remote 三态口径正确', () => {
    expect(isGapSelectableJob({})).toBe(true);
    expect(isGapSelectableJob({ origin: { kind: 'seed' } })).toBe(true);
    expect(isGapSelectableJob({ origin: { kind: 'remote' } })).toBe(false);
  });
});
