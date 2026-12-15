/**
 * S58 对比矩阵视图模型（纯函数）。
 *
 * 口径（S56 实测 + S58 任务书）：
 * - 无档案时 POST /api/compare 返回 400 profile_required，因此基础矩阵必须由前端用
 *   已加载的岗位字段本地投影，绝不调用接口、绝不显示空矩阵或假分数；
 * - 有档案时才用 /api/compare 的逐岗结果补齐匹配分、硬门槛结论与决策档位；
 * - 导出 CSV 与页面矩阵同源，字段随新矩阵更新。
 * 纪律：不 import fetch / window / document / storage，node 环境可直接单测。
 */
import type { CompareRow, Comparison } from '@/types';
import type { JobTableRow } from '@/features/jobPool/jobTableModel';
import { formatJobTitleSummary } from '@/components/jobPicker/jobPickerModel';

const MISSING = '—';
const MATCH_LOADING = '计算中…';

export interface CompareMatrixColumn {
  jobId: string;
  company: string;
  titleHeadline: string;
  titleCount: number;
  city: string;
  sourceLabel: string;
}

export interface CompareMatrixCell {
  text: string;
  /** 官方外链透传 URL，渲染层输出可点击链接 */
  href?: string;
  /** 缺失值/不可用值弱化展示 */
  muted?: boolean;
}

export interface CompareMatrixField {
  key: string;
  label: string;
  /** 与 model.columns 下标严格对齐 */
  cells: CompareMatrixCell[];
}

export interface CompareMatrixModel {
  columns: CompareMatrixColumn[];
  fields: CompareMatrixField[];
  /** 是否拿到至少一个岗位的真实匹配结果 */
  hasMatchData: boolean;
}

function textCell(value: string | null | undefined, suffix = ''): CompareMatrixCell {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return { text: MISSING, muted: true };
  return suffix ? { text: `${text}${suffix}` } : { text };
}

function matchCell(
  row: CompareRow | undefined,
  loading: boolean,
  read: (row: CompareRow) => string | null,
): CompareMatrixCell {
  if (!row) {
    return loading ? { text: MATCH_LOADING, muted: true } : { text: MISSING, muted: true };
  }
  if (row.status !== 'ok') return { text: '引擎失败', muted: true };
  const value = read(row);
  return value === null || value === '' ? { text: MISSING, muted: true } : { text: value };
}

/** 基础字段（无档案也完整可核验）：公司/城市/学历/届别/类型/行业/性质/截止/外链 */
function buildBaseFields(rows: JobTableRow[]): CompareMatrixField[] {
  return [
    { key: 'company', label: '公司', cells: rows.map((row) => textCell(row.company)) },
    { key: 'city', label: '城市', cells: rows.map((row) => textCell(row.city)) },
    { key: 'education', label: '学历门槛', cells: rows.map((row) => textCell(row.education)) },
    { key: 'cohort', label: '届别', cells: rows.map((row) => textCell(row.cohort)) },
    { key: 'recruitType', label: '招聘类型', cells: rows.map((row) => textCell(row.recruitType)) },
    { key: 'industry', label: '行业', cells: rows.map((row) => textCell(row.industry)) },
    {
      key: 'companyNature',
      label: '企业性质',
      cells: rows.map((row) => textCell(row.companyNature)),
    },
    {
      key: 'deadline',
      label: '截止时间',
      // 已截止与 S31 同一事实来源（deadlineStatus），只做文案标注，不改判定
      cells: rows.map((row) =>
        textCell(row.deadline, row.deadlineStatus === 'closed' ? '（已截止）' : ''),
      ),
    },
    {
      key: 'applyUrl',
      label: '官方外链',
      cells: rows.map((row) =>
        row.applyUrl ? { text: '官方外链', href: row.applyUrl } : { text: MISSING, muted: true },
      ),
    },
  ];
}

/** 有档案才投影的匹配字段：匹配分 / 硬门槛结论 / 决策档位 */
function buildMatchFields(
  rows: JobTableRow[],
  matchById: Map<string, CompareRow>,
  loading: boolean,
): CompareMatrixField[] {
  return [
    {
      key: 'totalScore',
      label: '匹配分',
      cells: rows.map((row) =>
        matchCell(matchById.get(row.id), loading, (match) =>
          match.totalScore === null ? null : String(match.totalScore),
        ),
      ),
    },
    {
      key: 'hardGateVerdict',
      label: '硬门槛结论',
      cells: rows.map((row) =>
        matchCell(matchById.get(row.id), loading, (match) => match.hardGateVerdict),
      ),
    },
    {
      key: 'decision',
      label: '决策档位',
      cells: rows.map((row) => matchCell(matchById.get(row.id), loading, (match) => match.decision)),
    },
  ];
}

/**
 * 构建对比矩阵：岗位为列、指标为行。
 * @param rows 已选岗位的表格视图模型（buildJobRow 产物，保持选择顺序）
 * @param comparison 有档案时的 /api/compare 结果；null 表示无档案或未返回
 * @param options.includeMatch 是否投影匹配分/门槛/档位（由档案就绪决定）
 * @param options.loading 匹配分是否在途，在途时显示「计算中…」而非假值
 */
export function buildCompareMatrixModel(
  rows: JobTableRow[],
  comparison: Comparison | null,
  options: { includeMatch: boolean; loading?: boolean },
): CompareMatrixModel {
  const list = Array.isArray(rows) ? rows : [];
  const loading = options?.loading === true;
  const matchById = new Map<string, CompareRow>();
  comparison?.rows.forEach((row) => {
    if (!matchById.has(row.jobId)) matchById.set(row.jobId, row);
  });

  const fields = buildBaseFields(list);
  if (options?.includeMatch) fields.push(...buildMatchFields(list, matchById, loading));

  return {
    columns: list.map((row) => ({
      jobId: row.id,
      company: row.company,
      titleHeadline: row.titleHeadline,
      titleCount: row.titleCount,
      city: row.city,
      sourceLabel: row.sourceLabel,
    })),
    fields,
    hasMatchData: comparison !== null && comparison.rows.some((row) => row.status === 'ok'),
  };
}

/** CSV 单元格转义：含逗号/引号/换行时双引号包裹，内部引号双写 */
function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/**
 * 导出 CSV：字段与页面矩阵同源，带 UTF-8 BOM、CRLF 行分隔。
 * 无档案时同样可导出基础字段，不依赖任何后端接口。
 */
export function buildCompareCsv(model: CompareMatrixModel): string {
  const header = ['岗位ID', '招聘岗位', ...model.fields.map((field) => field.label)];
  const lines = [header.map(escapeCsvCell).join(',')];
  model.columns.forEach((column, index) => {
    const cells = [
      column.jobId,
      formatJobTitleSummary(column.titleHeadline, column.titleCount),
      ...model.fields.map((field) => field.cells[index]?.text ?? MISSING),
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  });
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
