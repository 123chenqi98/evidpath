// S19 投递追踪纯函数模块：KPI 聚合、终态拆分、记录时间线确定性推导。
// 纪律：
// 1. 不 import React/DOM/fetch/localStorage，node 环境可直接单测；触网只在 ApplicationBoard 薄编排层。
// 2. 主链阶段与终态集合复用 ./transitions 的 STATUS_ORDER/TERMINAL_STATUSES，不声明第二份状态序列。
// 3. 时间线只消费记录现有字段：appliedAt（进入已投递的真实时间）与 updatedAt（当前态最近更新时间），
//    其余节点 timestamp 一律 null，服务端无事件历史表，严禁伪造任何逐段时间戳。
import type { ApplicationStatus, DashboardOverview } from '@/types';
import { STATUS_ORDER, TERMINAL_STATUSES } from './transitions';

/** 主链五态：直接截取 STATUS_ORDER 前 5 态（待投递→已投递→笔试→面试中→Offer） */
export const MAIN_CHAIN: ApplicationStatus[] = STATUS_ORDER.slice(0, 5);

export interface TrackingTimelineNode {
  status: ApplicationStatus;
  state: 'reached' | 'current' | 'pending';
  /** 仅「已投递」节点取 appliedAt、当前节点取 updatedAt；其余节点必须为 null */
  timestamp: string | null;
}

export interface TrackingTimeline {
  nodes: TrackingTimelineNode[];
  /** 已拒绝/已关闭时给出终态分支（含 updatedAt）；主链态时为 null */
  terminalBranch: { status: '已拒绝' | '已关闭'; at: string } | null;
}

/**
 * 由单条记录现有字段推导时间线；不接收任何历史数组、不产生新时间戳。
 * - 当前态在主链上：该态 current，其前（含）reached，其后 pending；
 *   current 节点取 updatedAt，已投递节点取 appliedAt，其余节点 null。
 * - 当前态为已拒绝/已关闭：主链仅「待投递」必然到达，「已投递」凭 appliedAt 判定，
 *   信息不足的节点一律 pending，终态分支携带状态与 updatedAt。
 */
export function deriveTimeline(item: {
  status: ApplicationStatus;
  appliedAt: string | null;
  updatedAt: string;
}): TrackingTimeline {
  const mainIndex = MAIN_CHAIN.indexOf(item.status);

  if (mainIndex !== -1) {
    const nodes: TrackingTimelineNode[] = MAIN_CHAIN.map((status, index) => {
      const state: TrackingTimelineNode['state'] =
        index < mainIndex ? 'reached' : index === mainIndex ? 'current' : 'pending';
      let timestamp: string | null = null;
      if (index === mainIndex) {
        timestamp = item.updatedAt;
      } else if (status === '已投递') {
        timestamp = item.appliedAt;
      }
      return { status, state, timestamp };
    });
    return { nodes, terminalBranch: null };
  }

  const terminalBranch: TrackingTimeline['terminalBranch'] =
    item.status === '已拒绝' || item.status === '已关闭'
      ? { status: item.status, at: item.updatedAt }
      : null;

  const nodes: TrackingTimelineNode[] = MAIN_CHAIN.map((status) => {
    if (status === '待投递') {
      return { status, state: 'reached', timestamp: null };
    }
    if (status === '已投递') {
      return item.appliedAt !== null
        ? { status, state: 'reached', timestamp: item.appliedAt }
        : { status, state: 'pending', timestamp: null };
    }
    return { status, state: 'pending', timestamp: null };
  });

  return { nodes, terminalBranch };
}

/** 按终态拆分，保持入参原顺序（updatedAt 倒序由服务端保证，函数不重排） */
export function splitByTerminal<T extends { status: ApplicationStatus }>(items: T[]): {
  active: T[];
  terminal: T[];
} {
  const active: T[] = [];
  const terminal: T[] = [];
  for (const item of items) {
    if (TERMINAL_STATUSES.includes(item.status)) {
      terminal.push(item);
    } else {
      active.push(item);
    }
  }
  return { active, terminal };
}

export interface TrackingKpi {
  key: 'total' | 'active' | 'terminal' | 'todo';
  label: string;
  value: number;
  hint: string;
}

/** 数字兜底：非有限数/缺失一律回退 0，截断为非负整数，杜绝 NaN/undefined */
function safeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

/**
 * 由 overview 真实字段构建四张 KPI；非有限数/缺失一律 0 兜底，禁止 NaN/undefined。
 * 口径：total=funnel.total；terminal=漏斗中 Offer/已拒绝/已关闭计数之和；
 * active=total-terminal（不小于 0）；todo=overview.todos 条数。
 */
export function buildTrackingKpi(overview: DashboardOverview): TrackingKpi[] {
  const stages = overview?.funnel?.stages;
  const terminal = Array.isArray(stages)
    ? stages
        .filter((stage) => TERMINAL_STATUSES.includes(stage.status))
        .reduce((sum, stage) => sum + safeCount(stage?.count), 0)
    : 0;
  const total = safeCount(overview?.funnel?.total);
  const active = Math.max(0, total - terminal);
  const todo = Array.isArray(overview?.todos) ? overview.todos.length : 0;

  return [
    {
      key: 'total',
      label: '投递总量',
      value: total,
      hint: '口径：overview.funnel.total 七态记录总量',
    },
    {
      key: 'active',
      label: '进行中',
      value: active,
      hint: '口径：总量减去 Offer/已拒绝/已关闭终态数',
    },
    {
      key: 'terminal',
      label: '已终态',
      value: terminal,
      hint: '口径：Offer/已拒绝/已关闭三态计数之和',
    },
    {
      key: 'todo',
      label: '待推进待办',
      value: todo,
      hint: '口径：overview.todos 非终态待办条数',
    },
  ];
}
