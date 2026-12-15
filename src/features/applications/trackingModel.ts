// S59 投递追踪纯函数：七态时间线推导 + 投递条目归一 / 排序 / 筛选 / 首页待办截断。
// 纪律：
// 1. 不 import React/DOM/fetch/localStorage，node 环境可直接单测；触网只在 ApplicationBoard / Home 薄编排层。
// 2. 状态序列与合法流转只复用 ./transitions 的前端镜像，不声明第二份规则；服务端 statusMachine 仍是唯一强制点。
// 3. 时间线只消费记录现有字段（appliedAt 进入已投递的真实时间、updatedAt 当前态最近更新时间），
//    其余节点 timestamp 一律 null，服务端无事件历史表，严禁伪造任何逐段时间戳。
// 4. 追踪页列表与首页「今日待办」预览共用同一份 TrackingEntry 结构与同一套排序/截断函数，
//    禁止两个页面各自再写一份映射或第二套待办列表。
// 5. S59b：目录 title 是「岗位A,岗位B,...」长串，条目内统一压缩为「首个岗位名 等 N 项」，
//    拆分与压缩分别复用 clusterConstants / jobPickerModel 的既有纯函数，不声明第二份规则。
import type {
  ApplicationStatus,
  ApplicationView,
  DashboardTodo,
  MatchDecision,
} from '@/types';
import { formatJobTitleSummary } from '@/components/jobPicker/jobPickerModel';
import { splitJobTitleItems } from '@/features/cluster/clusterConstants';
import { STATUS_ORDER, STATUS_TRANSITIONS, isTerminal, nextPrimaryStatus } from './transitions';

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

/** 状态色语义：只映射到既有 verdict-* 类名，组件不得再自造色值或第二套状态色 */
export type StatusTone = 'pass' | 'fail' | 'miss' | 'partial';

export function statusTone(status: ApplicationStatus): StatusTone {
  switch (status) {
    case 'Offer':
      return 'pass';
    case '已拒绝':
      return 'fail';
    case '已关闭':
      return 'miss';
    default:
      return 'partial';
  }
}

/**
 * 统一投递条目：追踪页列表与首页「今日待办」预览共用这一份结构与同一套映射函数。
 * 首页数据源 overview.todos 不携带 company / appliedAt / updatedAt，缺失字段一律 null，
 * 组件据此不渲染对应格子，绝不补造时间或公司名。
 */
export interface TrackingEntry {
  id: string;
  jobId: string;
  title: string | null;
  company: string | null;
  status: ApplicationStatus;
  note: string;
  appliedAt: string | null;
  /** 首页待办数据源没有更新时间时为 null */
  updatedAt: string | null;
  nextStatuses: ApplicationStatus[];
  /** 一键主推进目标；终态为 null */
  nextStatus: ApplicationStatus | null;
  resumeVersionName: string | null;
  decision: MatchDecision | null;
  /** 已投出（appliedAt 有值）且未进入终态，对应「进行中」筛选 */
  inProgress: boolean;
  /** 有合法下一步，对应「待行动」筛选，也是列表默认排序的最高优先级 */
  actionable: boolean;
  terminal: boolean;
}

/** 合法下一步：只读复用前端镜像，状态值异常时回退空数组而不是抛错 */
function legalNextStatuses(status: ApplicationStatus): ApplicationStatus[] {
  const targets = STATUS_TRANSITIONS[status];
  return Array.isArray(targets) ? [...targets] : [];
}

interface TrackingEntryInput {
  id: string;
  jobId: string;
  title: string | null;
  company: string | null;
  status: ApplicationStatus;
  note: string;
  appliedAt: string | null;
  updatedAt: string | null;
  nextStatuses: ApplicationStatus[];
  resumeVersionName: string | null;
  decision: MatchDecision | null;
}

function createEntry(input: TrackingEntryInput): TrackingEntry {
  const terminal = isTerminal(input.status);
  return {
    ...input,
    nextStatuses: [...input.nextStatuses],
    nextStatus: nextPrimaryStatus(input.status),
    inProgress: !terminal && input.appliedAt !== null,
    actionable: !terminal && input.nextStatuses.length > 0,
    terminal,
  };
}

/**
 * 岗位名展示压缩：目录 title 常见「技术管理,经营管理,工程管理,...」长串，
 * 列表只展示首个岗位名，多于一项时追加「等 N 项」；空串/空白串一律回 null，
 * 由组件回落展示 jobId，绝不补造岗位名。
 */
function displayJobTitle(title: string | null | undefined): string | null {
  if (typeof title !== 'string') return null;
  const items = splitJobTitleItems(title);
  if (items.length === 0) return null;
  return formatJobTitleSummary(items[0], items.length);
}

/** GET /api/applications 记录 → 统一条目 */
export function entryFromApplication(item: ApplicationView): TrackingEntry {
  return createEntry({
    id: item.id,
    jobId: item.jobId,
    title: displayJobTitle(item.job?.title),
    company: item.job?.company ?? null,
    status: item.status,
    note: item.note ?? '',
    appliedAt: item.appliedAt ?? null,
    updatedAt: item.updatedAt ?? null,
    nextStatuses: legalNextStatuses(item.status),
    resumeVersionName: item.resumeVersion?.name ?? null,
    decision: item.job?.decision ?? null,
  });
}

/** overview.todos 待办 → 统一条目（同一套字段，缺失字段保持 null） */
export function entryFromTodo(todo: DashboardTodo): TrackingEntry {
  return createEntry({
    id: todo.applicationId,
    jobId: todo.jobId,
    title: displayJobTitle(todo.title),
    company: null,
    status: todo.status,
    note: todo.note ?? '',
    appliedAt: null,
    updatedAt: null,
    // 服务端 todos 已带合法下一步；字段缺失时回退前端镜像，保证 actionable 判定不丢
    nextStatuses: Array.isArray(todo.nextStatuses)
      ? todo.nextStatuses
      : legalNextStatuses(todo.status),
    resumeVersionName: null,
    decision: null,
  });
}

export function buildTrackingEntries(items: ApplicationView[]): TrackingEntry[] {
  return items.map(entryFromApplication);
}

export function buildTrackingEntriesFromTodos(todos: DashboardTodo[]): TrackingEntry[] {
  return todos.map(entryFromTodo);
}

export type TrackingFilterKey = 'active' | 'actionable' | 'terminal' | 'all';

export interface TrackingFilterOption {
  key: TrackingFilterKey;
  label: string;
  /** 悬浮说明：一句话讲清筛选口径，避免「进行中」与「待行动」被读成同一件事 */
  hint: string;
}

/**
 * 状态筛选固定四档（顺序即界面顺序）。
 * 口径：进行中=已真实投出且未结束；待行动=有合法下一步需要我推进（含尚未投出的待投递）；
 * 已终态=Offer/已拒绝/已关闭；全部=不做状态过滤。
 */
export const TRACKING_FILTERS: TrackingFilterOption[] = [
  { key: 'active', label: '进行中', hint: '已投出、还没结束的投递' },
  { key: 'actionable', label: '待行动', hint: '有合法下一步、需要我推进的投递' },
  { key: 'terminal', label: '已终态', hint: 'Offer / 已拒绝 / 已关闭' },
  { key: 'all', label: '全部', hint: '全部投递记录' },
];

/** 首页待办预览上限：超过即提示去追踪页处理，不再堆第二套列表 */
export const TRACKING_PREVIEW_LIMIT = 3;

export function matchesTrackingFilter(entry: TrackingEntry, key: TrackingFilterKey): boolean {
  switch (key) {
    case 'active':
      return entry.inProgress;
    case 'actionable':
      return entry.actionable;
    case 'terminal':
      return entry.terminal;
    default:
      return true;
  }
}

/** 四档筛选的条数：用于筛选按钮上的计数，纯由入参条目决定 */
export function countTrackingEntries(entries: TrackingEntry[]): Record<TrackingFilterKey, number> {
  const counts: Record<TrackingFilterKey, number> = {
    active: 0,
    actionable: 0,
    terminal: 0,
    all: entries.length,
  };
  for (const entry of entries) {
    if (entry.inProgress) counts.active += 1;
    if (entry.actionable) counts.actionable += 1;
    if (entry.terminal) counts.terminal += 1;
  }
  return counts;
}

function parseTime(iso: string | null): number | null {
  if (iso === null) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : time;
}

/**
 * 默认排序：需要我行动（actionable）优先，其次更新时间倒序。
 * 时间缺失或非法时排在已知时间之后；两者完全相同时返回 0，交由 sort 的稳定性保持入参顺序。
 */
export function compareTrackingEntries(a: TrackingEntry, b: TrackingEntry): number {
  if (a.actionable !== b.actionable) return a.actionable ? -1 : 1;
  const aTime = parseTime(a.updatedAt);
  const bTime = parseTime(b.updatedAt);
  if (aTime === null && bTime === null) return 0;
  if (aTime === null) return 1;
  if (bTime === null) return -1;
  return bTime - aTime;
}

/** 返回新数组，不修改入参顺序（服务端顺序与调用方状态都不被就地改写） */
export function sortTrackingEntries(entries: TrackingEntry[]): TrackingEntry[] {
  return [...entries].sort(compareTrackingEntries);
}

/** 关键词命中公司 / 岗位名 / 岗位 ID，大小写不敏感；空关键词恒为真 */
export function matchesTrackingKeyword(entry: TrackingEntry, keyword: string): boolean {
  const needle = keyword.trim().toLowerCase();
  if (needle === '') return true;
  const haystack = [entry.title, entry.company, entry.jobId]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .map((value) => value.toLowerCase());
  return haystack.some((value) => value.includes(needle));
}

/** 追踪页主列表：状态筛选 + 关键词搜索，纯前端内存态 */
export function filterTrackingEntries(
  entries: TrackingEntry[],
  filter: TrackingFilterKey,
  keyword = '',
): TrackingEntry[] {
  return entries.filter(
    (entry) => matchesTrackingFilter(entry, filter) && matchesTrackingKeyword(entry, keyword),
  );
}

export interface TrackingPreview {
  /** 截断后的条目（最多 limit 条） */
  items: TrackingEntry[];
  /** 未截断的真实总数 */
  totalCount: number;
  /** 剩余未渲染条数，用于「还有 N 条，去追踪页处理」 */
  overflowCount: number;
  truncated: boolean;
}

/** 首页待办预览截断：与追踪页共用条目结构，只做条数收口，不做第二套映射 */
export function previewTrackingEntries(
  entries: TrackingEntry[],
  limit: number = TRACKING_PREVIEW_LIMIT,
): TrackingPreview {
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.trunc(limit) : TRACKING_PREVIEW_LIMIT;
  const items = entries.slice(0, safeLimit);
  return {
    items,
    totalCount: entries.length,
    overflowCount: Math.max(0, entries.length - items.length),
    truncated: entries.length > items.length,
  };
}
