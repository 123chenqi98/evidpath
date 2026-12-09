// S20 简历打印导出与岗位差距分析纯函数模块：差距报告推导、打印稿视图模型、引擎可选岗判定。
// 纪律（范式对齐 S19 applications/trackingModel.ts）：
// 1. 不 import React/DOM/fetch/localStorage，node 环境可直接单测；触网只在 GapAnalysisPanel 薄编排层。
// 2. 阈值常量在本模块独立声明并与服务端同值同口径，不 import 服务端代码。
// 3. 改进建议只能来自「维度 + 严重度」固定模板常量，禁止读取 match 之外的任何数据拼文案、禁止杜撰事实。
import type {
  Candidate,
  DimensionScore,
  MatchDecision,
  MatchDimension,
  MatchResult,
} from '@/types';
import { MATCH_DIMENSION_LABEL } from '@/types';

/**
 * 与 server/dashboard/dashboardConstants.js 的 GAP_SCORE_THRESHOLD 同值同口径：
 * 维度得分低于 70 计缺口，等于 70 不计（前端独立声明，不 import 服务端）。
 */
export const GAP_SCORE_THRESHOLD = 70;

/**
 * 维度固定顺序：与 server/scoring/scoringConstants.js 的 DIMENSION_ORDER 同序，
 * 也与 src/types/matchResults.ts 的 MatchDimension 联合声明顺序一致（前端独立声明，不 import 服务端）。
 */
const DIMENSION_ORDER: MatchDimension[] = [
  'd1HardGate',
  'd2Skill',
  'd3Experience',
  'd4Quantitative',
  'd5RiskFit',
];

const DIMENSION_RANK = new Map<MatchDimension, number>(
  DIMENSION_ORDER.map((dimension, index) => [dimension, index]),
);

export type GapSeverity = 'hard' | 'weak' | 'ok';

export interface GapItem {
  dimension: MatchDimension;
  /** 取 MATCH_DIMENSION_LABEL */
  label: string;
  score: number;
  verdict: DimensionScore['verdict'];
  severity: GapSeverity;
  /** 原样透传，不改写 */
  deductions: string[];
  jdQuote: string;
  candidateQuote: string;
  /** 维度+严重度模板文案，模块内集中声明 */
  suggestion: string;
}

export interface GapReport {
  jobId: string;
  totalScore: number;
  decision: MatchDecision;
  /** 排序后：hard → weak → ok，组内按 DIMENSION_ORDER */
  items: GapItem[];
  /** hard + weak 数量 */
  gapCount: number;
  /** ok 中分数最高者；无 ok 为 null */
  strongest: GapItem | null;
}

/** ok 项固定正向文案：所有维度共用一条，保证同输入同输出 */
const OK_SUGGESTION = '该维度已满足岗位要求，保持现有证据，并在面试中准备对应案例加以说明。';

/**
 * 改进建议固定模板：文案只引用维度职责与通用改进动作（补齐技能词、补充量化指标、强化经历相关性等），
 * 不读取 match 之外的任何数据，同输入必须同输出。
 */
const GAP_SUGGESTIONS: Record<MatchDimension, Record<'hard' | 'weak', string>> = {
  d1HardGate: {
    hard: '硬门槛存在硬性缺口：先核对学历、届别与偏好城市是否满足岗位要求，优先解决不达标项后再投递。',
    weak: '硬门槛部分匹配：核对学历层次、毕业届别与偏好城市的岗位口径，并在简历基本信息中补齐对应说明。',
  },
  d2Skill: {
    hard: '必备技能覆盖不足：对照 JD 必备技能词补齐技能清单，并在经历中补充对应工具或方法的实际使用证据。',
    weak: '技能覆盖偏弱：把岗位关键技能词补入技能清单，补充近义技能表述以及在项目中的具体应用场景。',
  },
  d3Experience: {
    hard: '经历相关度缺失：补充与岗位职责直接相关的经历段落，并围绕岗位职责重写经历描述。',
    weak: '经历相关度有待加强：在经历描述中突出与 JD 职责对应的动作与产出，强化与目标岗位的相关性。',
  },
  d4Quantitative: {
    hard: '量化成果缺失：为每段经历补充可核验的量化指标（百分比、倍数、规模量级），用数据支撑成果。',
    weak: '量化成果偏弱：补充更多带幅度与业务结果的量化指标，优先呈现与岗位价值直接相关的成果数据。',
  },
  d5RiskFit: {
    hard: '风险与适配存在硬伤：逐条核对 JD 风险线索，在简历中主动补充化解证据，如稳定性与适配口径说明。',
    weak: '风险适配偏弱：针对岗位风险线索补充对应经历或说明，降低招聘方对适配度的顾虑。',
  },
};

const HARD_VERDICTS: ReadonlySet<DimensionScore['verdict']> = new Set(['硬伤', '缺失']);

const SEVERITY_RANK: Record<GapSeverity, number> = { hard: 0, weak: 1, ok: 2 };

const EMPTY_PLACEHOLDER = '—';

/** 分数安全兜底：非有限数（NaN/undefined/缺失）归一为 0，保证报告无 NaN，不抛错 */
function safeScore(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * 严重度判定：
 * - verdict 为 硬伤/缺失 → hard；
 * - 非 hard 且分数为有限数并低于阈值 → weak（等于 70 不计 weak）；
 * - 其余（含非法/非有限分数）按安全口径兜底为 ok，不抛错、不产生 NaN。
 */
function resolveSeverity(verdict: DimensionScore['verdict'], rawScore: unknown): GapSeverity {
  if (HARD_VERDICTS.has(verdict)) return 'hard';
  if (
    typeof rawScore === 'number' &&
    Number.isFinite(rawScore) &&
    rawScore < GAP_SCORE_THRESHOLD
  ) {
    return 'weak';
  }
  return 'ok';
}

function buildGapItem(dimensionScore: DimensionScore): GapItem {
  const severity = resolveSeverity(dimensionScore.verdict, dimensionScore.score);
  return {
    dimension: dimensionScore.dimension,
    label: MATCH_DIMENSION_LABEL[dimensionScore.dimension],
    score: safeScore(dimensionScore.score),
    verdict: dimensionScore.verdict,
    severity,
    // 证据原样透传不改写；字段缺失时兜底为空串/空数组，保证渲染层无 undefined
    deductions: Array.isArray(dimensionScore.deductions) ? dimensionScore.deductions : [],
    jdQuote: typeof dimensionScore.jdQuote === 'string' ? dimensionScore.jdQuote : '',
    candidateQuote:
      typeof dimensionScore.candidateQuote === 'string' ? dimensionScore.candidateQuote : '',
    suggestion:
      severity === 'ok' ? OK_SUGGESTION : GAP_SUGGESTIONS[dimensionScore.dimension][severity],
  };
}

/**
 * 由 MatchResult 确定性推导差距报告；非法/非有限分数按安全兜底处理，不抛错、无 NaN。
 * 排序 hard → weak → ok，组内按 DIMENSION_ORDER；gapCount 只统计 hard+weak；
 * strongest 取 ok 中分数最高者（平分按 DIMENSION_ORDER 靠前者），无 ok 为 null。
 */
export function deriveGapReport(match: MatchResult): GapReport {
  const dimensions = Array.isArray(match?.dimensions) ? match.dimensions : [];
  const items = dimensions.map(buildGapItem).sort((a, b) => {
    const severityDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (severityDiff !== 0) return severityDiff;
    return (
      (DIMENSION_RANK.get(a.dimension) ?? DIMENSION_ORDER.length) -
      (DIMENSION_RANK.get(b.dimension) ?? DIMENSION_ORDER.length)
    );
  });

  const gapCount = items.filter((item) => item.severity !== 'ok').length;

  const strongest = items
    .filter((item) => item.severity === 'ok')
    .reduce<GapItem | null>((current, item) => {
      if (!current) return item;
      if (item.score > current.score) return item;
      if (item.score === current.score) {
        const itemRank = DIMENSION_RANK.get(item.dimension) ?? DIMENSION_ORDER.length;
        const currentRank = DIMENSION_RANK.get(current.dimension) ?? DIMENSION_ORDER.length;
        return itemRank < currentRank ? item : current;
      }
      return current;
    }, null);

  return {
    jobId: match.jobId,
    totalScore: safeScore(match?.totalScore),
    decision: match.decision,
    items,
    gapCount,
    strongest,
  };
}

/**
 * 引擎可选岗 = 非远程岗（origin 缺失或 kind !== 'remote'）。
 * 与 S17 ClusterWorkbench 内联守卫、S18 compareSelection.isEngineEligible 同语义（D1 隔离不推翻）：
 * 远程校招岗不进入 match 引擎，故不进入差距分析选岗器。
 */
export function isGapSelectableJob(job: { origin?: { kind?: string } }): boolean {
  return !job.origin || job.origin.kind !== 'remote';
}

export interface ResumeSheetExperience {
  /** `${kind} · ${name}`，缺项兜底 */
  heading: string;
  /** role 与 period 组合，缺项兜底 */
  rolePeriod: string;
  /** 空串给「—」 */
  description: string;
  /** 原样数组，空数组由组件渲染占位 */
  metrics: string[];
}

export interface ResumeSheetModel {
  name: string;
  /** 学历/届别/目标方向/偏好城市，空值给「—」 */
  metaLines: string[];
  skills: string[];
  experiences: ResumeSheetExperience[];
}

function trimText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 字符串数组按「、」拼接，空数组/缺失给「—」 */
function joinOrPlaceholder(values: unknown): string {
  if (!Array.isArray(values)) return EMPTY_PLACEHOLDER;
  const text = values
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter(Boolean)
    .join('、');
  return text || EMPTY_PLACEHOLDER;
}

/**
 * Candidate → 打印稿视图模型：纯映射、trim、空数组兜底，不做任何触网与持久化；
 * 字段缺失/空数组一律兜底，输出无 undefined/null 字符串，且不修改入参（不可变）。
 */
export function buildResumeSheet(profile: Candidate): ResumeSheetModel {
  const name = trimText(profile?.name) || EMPTY_PLACEHOLDER;
  const metaLines = [
    `学历：${trimText(profile?.education) || EMPTY_PLACEHOLDER}`,
    `届别：${trimText(profile?.cohort) || EMPTY_PLACEHOLDER}`,
    `目标方向：${joinOrPlaceholder(profile?.targetDirections)}`,
    `偏好城市：${joinOrPlaceholder(profile?.preferredCities)}`,
  ];

  const skills = Array.isArray(profile?.skills)
    ? profile.skills.map(trimText).filter(Boolean)
    : [];

  const experiences: ResumeSheetExperience[] = Array.isArray(profile?.experiences)
    ? profile.experiences.map((exp) => {
        const kind = trimText(exp?.kind) || EMPTY_PLACEHOLDER;
        const expName = trimText(exp?.name) || EMPTY_PLACEHOLDER;
        const role = trimText(exp?.role);
        const period = trimText(exp?.period);
        return {
          heading: `${kind} · ${expName}`,
          rolePeriod: [role, period].filter(Boolean).join(' · ') || EMPTY_PLACEHOLDER,
          description: trimText(exp?.description) || EMPTY_PLACEHOLDER,
          metrics: Array.isArray(exp?.metrics) ? exp.metrics : [],
        };
      })
    : [];

  return { name, metaLines, skills, experiences };
}
