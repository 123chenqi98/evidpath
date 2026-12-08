// 循岗 EvidPath · S8 对比结果 CSV 渲染（确定性纯函数，无 IO、无随机）
// 纪律：带 UTF-8 BOM 保证 Excel 打开中文不乱码；列顺序固定；同输入连渲染两次逐字符一致。
import { DIMENSION_ORDER } from '../scoring/scoringConstants.js';

// UTF-8 BOM 转义形式集中声明，避免不可见字符被编辑器误处理
const UTF8_BOM = '\uFEFF';

// 列固定：岗位ID,公司,岗位,城市,决策档位,总分,硬门槛,D1硬门槛,D2技能,D3经历,D4量化,D5风险,风险标签
const CSV_HEADER = [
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

// 含逗号 / 双引号 / 换行的单元格用双引号包裹，内部引号双写
function escapeCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function rowToCells(row) {
  const riskCell =
    row.status === 'failed'
      ? `引擎失败：${row.error?.message ?? row.error?.code ?? '未知错误'}`
      : (row.riskTags ?? []).join('、');
  return [
    row.jobId,
    row.company,
    row.title,
    row.city,
    row.decision,
    row.totalScore,
    row.hardGateVerdict,
    ...DIMENSION_ORDER.map((key) => row.dimensionScores?.[key] ?? null),
    riskCell,
  ];
}

/**
 * 渲染带 BOM 的 CSV 字符串，行分隔统一 \r\n。
 * @param {object} comparison buildComparison 的产物
 * @returns {string}
 */
export function renderComparisonCsv(comparison) {
  const lines = [CSV_HEADER.map(escapeCell).join(',')];
  for (const row of comparison.rows) {
    lines.push(rowToCells(row).map(escapeCell).join(','));
  }
  return `${UTF8_BOM}${lines.join('\r\n')}\r\n`;
}
