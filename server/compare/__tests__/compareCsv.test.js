// S8 对比 CSV 渲染单测：BOM、固定表头顺序、RFC4180 转义与渲染确定性。
import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { buildComparison } from '../compareEngine.js';
import { renderComparisonCsv } from '../compareCsv.js';

const parsedResume = parseResumeFromJson(candidate);

const HEADER = [
  '岗位ID',
  '公司',
  '岗位',
  '城市',
  '决策档位',
  '总分',
  '硬门槛',
  'D1硬门槛',
  'D2技能',
  'D3经历',
  'D4量化',
  'D5风险',
  '风险标签',
];

// 构造含逗号 / 双引号 / 换行的合成对比结果，专测转义
function syntheticComparison() {
  return {
    rows: [
      {
        jobId: 'JOB-X1',
        company: '星河,数据"公司\n深圳部',
        title: '数据分析,高级',
        city: '杭州',
        status: 'ok',
        decision: '冲刺',
        totalScore: 91,
        hardGateVerdict: '满足',
        dimensionScores: {
          d1HardGate: 100,
          d2Skill: 79,
          d3Experience: 88,
          d4Quantitative: 100,
          d5RiskFit: 90,
        },
        riskTags: ['晚间值班'],
        evidenceHints: [],
      },
    ],
  };
}

describe('renderComparisonCsv BOM 与表头', () => {
  it('首字符为 UTF-8 BOM，表头 13 列且顺序固定', () => {
    const csv = renderComparisonCsv(syntheticComparison());
    expect(csv.charCodeAt(0)).toBe(0xfeff);

    const withoutBom = csv.slice(1);
    const lines = withoutBom.split('\r\n');
    expect(lines[0].split(',')).toEqual(HEADER);
    // 末尾保留一个空串（尾随 CRLF），数据行数与 rows 一致
    expect(lines.slice(1, -1)).toHaveLength(1);
  });
});

describe('renderComparisonCsv 转义', () => {
  it('含逗号 / 引号 / 换行的单元格被双引号包裹，内部引号双写', () => {
    const csv = renderComparisonCsv(syntheticComparison());
    // 公司字段同时含逗号、双引号、换行 → 整体加引号且内部引号双写
    expect(csv).toContain('"星河,数据""公司\n深圳部"');
    // 岗位字段含逗号 → 加引号
    expect(csv).toContain('"数据分析,高级"');
    // 普通字段不加引号
    expect(csv).toContain(',杭州,冲刺,91,满足,');
  });

  it('失败行风险列回填可读错误文案，列数仍与表头一致', () => {
    const csv = renderComparisonCsv({
      rows: [
        {
          jobId: 'JOB-E1',
          company: '公司',
          title: '岗位',
          city: '北京',
          status: 'failed',
          decision: null,
          totalScore: null,
          hardGateVerdict: null,
          dimensionScores: {
            d1HardGate: null,
            d2Skill: null,
            d3Experience: null,
            d4Quantitative: null,
            d5RiskFit: null,
          },
          riskTags: [],
          evidenceHints: [],
          error: { code: 'compare_engine_error', message: 'match boom' },
        },
      ],
    });
    const lines = csv.slice(1).split('\r\n');
    // lines[0] 为表头，lines[1] 为唯一数据行，末尾为空串（尾随 CRLF）
    const cells = lines[1].split(',');
    expect(cells).toHaveLength(HEADER.length);
    expect(cells[cells.length - 1]).toBe('引擎失败：match boom');
  });
});

describe('renderComparisonCsv 确定性与真实数据', () => {
  it('真实 buildComparison 产物：含岗位 id 与总分，连渲染两次逐字符一致', async () => {
    const comparison = await buildComparison({
      jobIds: ['JOB-001', 'JOB-002'],
      jobs,
      candidate,
      parsedResume,
    });
    const first = renderComparisonCsv(comparison);
    const second = renderComparisonCsv(comparison);
    expect(first).toBe(second);
    expect(first).toContain('JOB-001');
    expect(first).toContain('JOB-002');
    expect(first).toContain(',91,');
  });
});
