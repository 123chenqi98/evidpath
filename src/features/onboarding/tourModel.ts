// S22 交互式产品漫游纯函数模型：步骤常量与索引计算的唯一事实来源。
// 纪律：禁止 import React/DOM/fetch/storage，仅允许 type-only 引用 navConfig 的 TabKey；
// 同输入同输出，node 环境可直接单测。锚点值与 tab 同字，由侧栏 data-tour-anchor 承接。
import type { TabKey } from '@/app/navConfig';

export interface TourStep {
  tab: TabKey;
  /** data-tour-anchor 选择器值，与 tab 同字 */
  anchor: string;
  title: string;
  desc: string;
}

/**
 * 固定漫游动线：模拟真实求职链路「总览 → 准备 → 发现 → 决策 → 追踪」，
 * 末步补 S21 网申助手。文案只讲解页面真实能力与动线关系，不承诺不存在的功能。
 */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    tab: 'home',
    anchor: 'home',
    title: '工作台首页',
    desc: '求职进度、今日待办与关键指标在这里一屏总览。漫游将顺着「准备 → 发现 → 决策 → 追踪」的真实求职动线，带你走通每个核心页面。',
  },
  {
    tab: 'resume',
    anchor: 'resume',
    title: '简历解析',
    desc: '上传文本型 PDF 或使用样例档案，解析出结构化简历。后续岗位评分与证据引用都以这份档案为事实基线。',
  },
  {
    tab: 'jobs',
    anchor: 'jobs',
    title: '岗位池',
    desc: '浏览多源聚合的校招 JD 与硬门槛，打开岗位抽屉可生成五维匹配分析，每个扣分都附简历与 JD 的双向原文出处。',
  },
  {
    tab: 'cluster',
    anchor: 'cluster',
    title: '决策集群',
    desc: '五个角色按门禁顺序对岗位产出证据化评分，逐段签批后汇总为岗位备战包，帮你在投递前完成有理有据的取舍。',
  },
  {
    tab: 'applications',
    anchor: 'applications',
    title: '投递追踪',
    desc: '真实新建的投递记录交由七态状态机接管，待办、漏斗与时间线在同一页同步更新，后续跟进不再靠记忆。',
  },
  {
    tab: 'applyKit',
    anchor: 'applyKit',
    title: '网申助手',
    desc: '查看浏览器插件教学，并把档案字段一键复制到剪贴板，网申填表时不用在多个页面之间来回切换。',
  },
];

export const TOUR_LENGTH: number = TOUR_STEPS.length;

/** 越界（含 NaN/无穷/非整数）一律钳到 [0, TOUR_LENGTH-1]，保证索引永远可消费 */
export function clampTourStep(index: number): number {
  if (!Number.isFinite(index)) {
    // NaN 与负无穷回退首步，正无穷视为超大值钳到末步
    return index > 0 ? TOUR_LENGTH - 1 : 0;
  }
  const normalized = Math.trunc(index);
  if (normalized < 0) return 0;
  if (normalized > TOUR_LENGTH - 1) return TOUR_LENGTH - 1;
  return normalized;
}

export function isLastTourStep(index: number): boolean {
  return clampTourStep(index) === TOUR_LENGTH - 1;
}

/** 越界或非整数返回 null，由组件降级到首步 */
export function tourStepAt(index: number): TourStep | null {
  if (!Number.isInteger(index) || index < 0 || index >= TOUR_LENGTH) return null;
  return TOUR_STEPS[index] ?? null;
}
