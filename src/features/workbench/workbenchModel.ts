// S13 工作台首页视图模型：纯函数/纯数据模块，node 环境可直接单测。
// 纪律：
// 1. 不 import React/DOM/fetch/localStorage，不 import '@/lib/api'；触网只在 Home.tsx 薄编排层。
// 2. 进度只复用 onboarding 既有纯函数 deriveProgress/nextPendingStep，不持有第二份进度源、不写 store。
// 3. 所有计数零值兜底，严禁 NaN/undefined；只做真实字段聚合，不编造后端未提供的趋势/环比数据。
import type { TabKey } from '@/app/navConfig';
import { findNavSubItem } from '@/app/navConfig';
import type { DashboardOverview, DashboardTodo } from '@/types';
import {
  deriveProgress,
  nextPendingStep,
  type OnboardingProgress,
  type OnboardingState,
  type OnboardingStepKey,
} from '@/features/onboarding/onboardingStore';

/** 首页待办只展示前 5 条，完整清单深链投递看板 */
export const WORKBENCH_TODO_LIMIT = 5;

/** 四步使命 → 建议下一步 CTA 的映射（唯一事实来源，禁止在 TSX 事件里写死） */
const NEXT_STEP_TAB: Record<OnboardingStepKey, TabKey> = {
  s1_resume: 'resume',
  s2_evidence: 'jobs',
  s3_cluster: 'cluster',
  s4_track: 'applications',
};

/** 首屏「现在做这一步」的一句话动作：说清在本模块里具体点哪里，不重复任何投递待办 */
const NEXT_STEP_ACTION: Record<OnboardingStepKey, string> = {
  s1_resume: '上传一份文本型 PDF，按板块核对和编辑简历。',
  s2_evidence: '打开任意岗位，生成一次匹配分析看证据。',
  s3_cluster: '选一个岗位跑任一阶段，到门禁处签批。',
  s4_track: '把看中的岗位加入投递看板，开始跟踪。',
};

/** 主按钮文案：动词开头，明确落点，禁止出现「更多/详情」这类无效动词 */
const NEXT_STEP_ACTION_LABEL: Record<OnboardingStepKey, string> = {
  s1_resume: '去解析简历',
  s2_evidence: '去岗位池看证据',
  s3_cluster: '去跑决策集群',
  s4_track: '去投递追踪',
};

/** 入口白话解释直接复用 navConfig 的 duty，保证侧栏与首页入口是同一句话、同一上限 */
function navPlain(tab: TabKey): string {
  return findNavSubItem(tab)?.duty ?? '';
}

/** 快速开始 CTA 静态配置：覆盖五个现有功能，顺序即建议动线顺序 */
export interface WorkbenchCtaConfig {
  tab: TabKey;
  title: string;
  desc: string;
  /** ≤20 字白话解释：与 navConfig 同源，入口卡直接展示，不再让用户猜术语 */
  plain: string;
  /** 关联的使命步骤；对比决策不参与四步打勾，为 null */
  stepKey: OnboardingStepKey | null;
}

export const WORKBENCH_CTAS: WorkbenchCtaConfig[] = [
  {
    tab: 'resume',
    title: '简历解析',
    desc: '解析简历形成结构化档案，奠定后续评分的事实基线。',
    plain: navPlain('resume'),
    stepKey: 's1_resume',
  },
  {
    tab: 'jobs',
    title: '岗位池',
    desc: '浏览外部真实校招岗位（含企业官方投递入口）与本地虚构示例 JD，查看岗位五维评分证据。',
    plain: navPlain('jobs'),
    stepKey: 's2_evidence',
  },
  {
    tab: 'cluster',
    title: '决策集群',
    desc: '五角色按门禁顺序产出证据，汇总岗位备战包。',
    plain: navPlain('cluster'),
    stepKey: 's3_cluster',
  },
  {
    tab: 'compare',
    title: '对比决策',
    desc: '多岗位横向证据取舍，输出排序与推荐结论。',
    plain: navPlain('compare'),
    stepKey: null,
  },
  {
    tab: 'applications',
    title: '投递追踪',
    desc: 'KPI、行内待办、七态表格与时间线一站式追踪。',
    plain: navPlain('applications'),
    stepKey: 's4_track',
  },
];

export interface WorkbenchCta extends WorkbenchCtaConfig {
  /** 是否为当前「建议下一步」高亮卡；allDone 时全部为 false */
  suggested: boolean;
}

/**
 * S39 首屏「现在做这一步」：
 * 只表达四步使命里的当前一步（标题 + 白话解释 + 一句话动作 + 可点按钮），
 * 不引用 overview.todos，杜绝与下方「今日待办」列表重复表达同一件事。
 * 四步全部完成时仍给出收尾落点，保证首屏永远有可执行 CTA。
 */
export interface WorkbenchNextAction {
  /** 按钮落点模块 */
  tab: TabKey;
  /** 模块名（来自 WORKBENCH_CTAS.title）；allDone 时为完成态标题 */
  title: string;
  /** ≤20 字白话解释，与侧栏入口同源 */
  plain: string;
  /** 一句话动作：在本模块里具体做什么 */
  action: string;
  /** 主按钮文案 */
  actionLabel: string;
  /** 是否为四步全部跑通的收尾态 */
  allDone: boolean;
  /** 关联使命步骤；完成态为 null */
  stepKey: OnboardingStepKey | null;
}

/** 四步全部完成后的收尾动作：仍给落点，不留死胡同 */
const ALL_DONE_NEXT_ACTION: WorkbenchNextAction = {
  tab: 'applications',
  title: '四步使命已全部跑通',
  plain: '继续维护每条投递进展',
  action: '后续只需在投递追踪里更新每条投递的状态与待办。',
  actionLabel: '去投递追踪',
  allDone: true,
  stepKey: null,
};

/** 由待完成步骤派生首屏动作；pendingStep 为 null 时返回收尾态 */
export function buildNextAction(pendingStep: OnboardingStepKey | null): WorkbenchNextAction {
  if (pendingStep === null) return ALL_DONE_NEXT_ACTION;
  const cta = WORKBENCH_CTAS.find((candidate) => candidate.stepKey === pendingStep);
  return {
    tab: NEXT_STEP_TAB[pendingStep],
    title: cta ? cta.title : '下一步',
    plain: cta ? cta.plain : '',
    action: NEXT_STEP_ACTION[pendingStep],
    actionLabel: NEXT_STEP_ACTION_LABEL[pendingStep],
    allDone: false,
    stepKey: pendingStep,
  };
}

export type WorkbenchMetricKey =
  | 'applicationsTotal'
  | 'todoCount'
  | 'matchedJobCount'
  | 'capabilityGapCount';

export interface WorkbenchMetric {
  key: WorkbenchMetricKey;
  value: number;
  label: string;
  /** 一句话口径说明，保证指标可溯源 */
  hint: string;
}

export interface WorkbenchTodoGroup {
  /** 截断后的待办（最多 WORKBENCH_TODO_LIMIT 条） */
  items: DashboardTodo[];
  /** 未截断的真实总数 */
  totalCount: number;
  /** 是否发生截断，决定是否渲染「查看全部待办」 */
  truncated: boolean;
}

export interface WorkbenchModel {
  progress: OnboardingProgress;
  /** 0–100 整数百分比，total 为 0 时回退 0 */
  progressPercent: number;
  metrics: WorkbenchMetric[];
  todos: WorkbenchTodoGroup;
  /** 建议下一步落点；四步全部完成时为 null，不强制高亮任何 CTA */
  nextStepTab: TabKey | null;
  /** 首屏「现在做这一步」：恒非空，保证第一屏一定有可执行动作 */
  nextAction: WorkbenchNextAction;
  ctas: WorkbenchCta[];
  /** 透传 overview.overallDegraded，首页据此渲染离线降级横幅 */
  degraded: boolean;
}

/** 数字兜底：非有限数/缺失一律回退 0，截断为非负整数，杜绝 NaN/undefined */
function safeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

/** 数组兜底：字段缺失或非数组时回退空数组 */
function safeArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

/** 使命进度百分比：零分母返回 0，done 超过 total 时收敛到 100 */
export function getProgressPercent(done: number, total: number): number {
  const safeTotal = safeCount(total);
  if (safeTotal === 0) return 0;
  const safeDone = Math.min(safeCount(done), safeTotal);
  return Math.round((safeDone / safeTotal) * 100);
}

/**
 * 聚合工作台首页视图模型（纯函数）。
 * @param overview GET /api/dashboard/overview 的 item 真实字段
 * @param onboardingState onboarding store 当前 state（只读，不修改）
 */
export function buildWorkbenchModel(
  overview: DashboardOverview,
  onboardingState: OnboardingState,
): WorkbenchModel {
  const progress = deriveProgress(onboardingState);
  const pendingStep = nextPendingStep(onboardingState);
  const nextStepTab = pendingStep ? NEXT_STEP_TAB[pendingStep] : null;

  const todos = safeArray(overview?.todos);
  const capabilityGaps = safeArray(overview?.capabilityGaps);

  const metrics: WorkbenchMetric[] = [
    {
      key: 'applicationsTotal',
      value: safeCount(overview?.funnel?.total),
      label: '投递总数',
      hint: '口径：投递看板七态记录总量（funnel.total）',
    },
    {
      key: 'todoCount',
      value: todos.length,
      label: '待推进待办',
      hint: '口径：非终态投递数，合法下一步取自状态机 nextStatuses',
    },
    {
      key: 'matchedJobCount',
      value: safeCount(overview?.scoreDistribution?.matchedJobCount),
      label: '已生成匹配分析岗位',
      hint: '口径：已产出 MatchResult 的岗位数（scoreDistribution.matchedJobCount）',
    },
    {
      key: 'capabilityGapCount',
      value: capabilityGaps.length,
      label: '待补能力缺口维度',
      hint: '口径：维度分低于阈值的缺口维度数（capabilityGaps.length）',
    },
  ];

  return {
    progress,
    progressPercent: getProgressPercent(progress.done, progress.total),
    metrics,
    todos: {
      items: todos.slice(0, WORKBENCH_TODO_LIMIT),
      totalCount: todos.length,
      truncated: todos.length > WORKBENCH_TODO_LIMIT,
    },
    nextStepTab,
    nextAction: buildNextAction(pendingStep),
    ctas: WORKBENCH_CTAS.map((cta) => ({
      ...cta,
      suggested: nextStepTab !== null && cta.tab === nextStepTab,
    })),
    degraded: overview?.overallDegraded === true,
  };
}
