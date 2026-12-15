// S58 对比矩阵纯函数测试：基础字段投影、有档案匹配字段、CSV 同源导出。
import { describe, expect, it } from 'vitest';
import { buildJobRow } from '@/features/jobPool/jobTableModel';
import { buildCompareCsv, buildCompareMatrixModel } from '../compareMatrixModel';

function makeJob(overrides = {}) {
  return {
    id: 'AJOB-001',
    company: '字节跳动',
    title: '数据分析师、数据工程师',
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: 'JD 原文',
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: ['SQL'],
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

const ROWS = [
  buildJobRow(makeJob()),
  buildJobRow(
    makeJob({
      id: 'AJOB-002',
      company: '乙金融, "合规" 公司',
      title: '风控建模',
      city: '上海',
      educationRequired: '硕士',
      cohortRequired: '2027 届',
      recruitType: '秋招',
      origin: {
        kind: 'remote',
        sourceLabel: '27届网申汇总表',
        applyUrl: null,
        deadline: '2000/01/01',
        industry: null,
        companyNature: null,
      },
    }),
  ),
];

const COMPARISON = {
  engineVersion: 'test',
  candidateId: 'c1',
  selectedJobIds: ['AJOB-001', 'AJOB-002'],
  deduped: false,
  rows: [
    {
      jobId: 'AJOB-001',
      title: '数据分析师、数据工程师',
      company: '字节跳动',
      city: '北京',
      status: 'ok',
      decision: '建议投递',
      totalScore: 82,
      hardGateVerdict: '满足',
      dimensionScores: {},
      riskTags: [],
      evidenceHints: [],
    },
    {
      jobId: 'AJOB-002',
      title: '风控建模',
      company: '乙金融',
      city: '上海',
      status: 'failed',
      decision: null,
      totalScore: null,
      hardGateVerdict: null,
      dimensionScores: {},
      riskTags: [],
      evidenceHints: [],
      error: { code: 'engine_error', message: '引擎异常' },
    },
  ],
  ranking: [],
  recommendation: null,
  overallDegraded: false,
  degradeReasons: [],
  allFailed: false,
};

describe('buildCompareMatrixModel 基础字段投影（无档案）', () => {
  it('无档案只投影 9 个可核验字段，字段顺序固定', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    expect(model.fields.map((field) => field.label)).toEqual([
      '公司',
      '城市',
      '学历门槛',
      '届别',
      '招聘类型',
      '行业',
      '企业性质',
      '截止时间',
      '官方外链',
    ]);
    expect(model.hasMatchData).toBe(false);
  });

  it('值按已选顺序与列严格对齐，缺失字段回落「—」', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    const byLabel = Object.fromEntries(model.fields.map((field) => [field.label, field]));
    expect(model.columns.map((column) => column.jobId)).toEqual(['AJOB-001', 'AJOB-002']);
    expect(byLabel['公司'].cells.map((cell) => cell.text)).toEqual([
      '字节跳动',
      '乙金融, "合规" 公司',
    ]);
    expect(byLabel['城市'].cells.map((cell) => cell.text)).toEqual(['北京', '上海']);
    expect(byLabel['行业'].cells[1]).toEqual({ text: '—', muted: true });
    expect(byLabel['企业性质'].cells[1]).toEqual({ text: '—', muted: true });
  });

  it('官方外链有 URL 时输出可点击 href，无 URL 时弱化「—」', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    const link = model.fields.find((field) => field.key === 'applyUrl');
    expect(link.cells[0]).toEqual({ text: '官方外链', href: 'https://example.com/apply/1' });
    expect(link.cells[1]).toEqual({ text: '—', muted: true });
  });

  it('已截止岗位在截止列标注（已截止）', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    const deadline = model.fields.find((field) => field.key === 'deadline');
    expect(deadline.cells[0].text).toBe('2099/01/01');
    expect(deadline.cells[1].text).toBe('2000/01/01（已截止）');
  });
});

describe('buildCompareMatrixModel 有档案匹配字段', () => {
  it('追加匹配分/硬门槛结论/决策档位三行', () => {
    const model = buildCompareMatrixModel(ROWS, COMPARISON, { includeMatch: true });
    expect(model.fields.map((field) => field.label)).toEqual([
      '公司',
      '城市',
      '学历门槛',
      '届别',
      '招聘类型',
      '行业',
      '企业性质',
      '截止时间',
      '官方外链',
      '匹配分',
      '硬门槛结论',
      '决策档位',
    ]);
    expect(model.hasMatchData).toBe(true);
  });

  it('正常岗位透传真实分数与结论，失败岗位明确标注「引擎失败」', () => {
    const model = buildCompareMatrixModel(ROWS, COMPARISON, { includeMatch: true });
    const byLabel = Object.fromEntries(model.fields.map((field) => [field.label, field]));
    expect(byLabel['匹配分'].cells[0]).toEqual({ text: '82' });
    expect(byLabel['硬门槛结论'].cells[0]).toEqual({ text: '满足' });
    expect(byLabel['决策档位'].cells[0]).toEqual({ text: '建议投递' });
    expect(byLabel['匹配分'].cells[1]).toEqual({ text: '引擎失败', muted: true });
    expect(byLabel['硬门槛结论'].cells[1].muted).toBe(true);
  });

  it('匹配结果未返回时展示「计算中…」，绝不编造分数', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: true, loading: true });
    const score = model.fields.find((field) => field.key === 'totalScore');
    expect(score.cells[0]).toEqual({ text: '计算中…', muted: true });
  });

  it('接口返回但缺少某岗位行时该列回落「—」', () => {
    const partial = { ...COMPARISON, rows: [COMPARISON.rows[0]] };
    const model = buildCompareMatrixModel(ROWS, partial, { includeMatch: true, loading: false });
    const score = model.fields.find((field) => field.key === 'totalScore');
    expect(score.cells[1]).toEqual({ text: '—', muted: true });
  });
});

describe('buildCompareCsv CSV 与矩阵同源', () => {
  it('带 UTF-8 BOM、CRLF，表头含岗位ID/招聘岗位与全部矩阵字段', () => {
    const model = buildCompareMatrixModel(ROWS, COMPARISON, { includeMatch: true });
    const csv = buildCompareCsv(model);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const [header] = csv.slice(1).split('\r\n');
    expect(header.split(',')).toEqual([
      '岗位ID',
      '招聘岗位',
      '公司',
      '城市',
      '学历门槛',
      '届别',
      '招聘类型',
      '行业',
      '企业性质',
      '截止时间',
      '官方外链',
      '匹配分',
      '硬门槛结论',
      '决策档位',
    ]);
  });

  it('岗位行按选择顺序输出，含逗号/引号的单元格被正确转义', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    const csv = buildCompareCsv(model);
    const lines = csv.slice(1).split('\r\n').filter(Boolean);
    expect(lines[1].startsWith('AJOB-001,数据分析师 等 2 项,字节跳动,北京')).toBe(true);
    expect(lines[2]).toContain('"乙金融, ""合规"" 公司"');
  });

  it('无档案同样可导出基础字段，不出现匹配分列', () => {
    const model = buildCompareMatrixModel(ROWS, null, { includeMatch: false });
    const csv = buildCompareCsv(model);
    expect(csv).not.toContain('匹配分');
    expect(csv).toContain('官方外链');
  });

  it('空矩阵只输出表头，不抛错', () => {
    const model = buildCompareMatrixModel([], null, { includeMatch: false });
    const csv = buildCompareCsv(model);
    expect(csv.slice(1).trim().split('\r\n')).toEqual([
      '岗位ID,招聘岗位,公司,城市,学历门槛,届别,招聘类型,行业,企业性质,截止时间,官方外链',
    ]);
  });
});
