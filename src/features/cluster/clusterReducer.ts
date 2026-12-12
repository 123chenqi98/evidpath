// S7 集群前端状态机：useReducer 持有，刷新即重置（后端幂等，重跑代价低；不引入 localStorage）。
// 门禁铁律：阶段 done 后进入 blocked，必须等用户「批准并继续」才推进下一阶段，
// 未批准前任何 action 都不会自动下发下一阶段请求。
// S17：新增 rejected 状态、审阅轨迹（reviews）、驳回/链路重置/阶段回看 action；
// reducer 保持纯函数——不碰 DOM/fetch/localStorage，时间戳一律由组件层 Date.now() 注入。
import type {
  ClusterReviewRecord,
  ClusterStageKey,
  ClusterStageResult,
  ClusterStageStatus,
} from '@/types/cluster';

/** 仅保存阶段键的结构顺序；角色名、职责、门禁标记等定义全部来自后端蓝图 */
export const CLUSTER_STAGE_KEYS: ClusterStageKey[] = [
  'screen',
  'diagnose',
  'plan',
  'interview',
  'track',
];

export const STAGE_STATUS_LABEL: Record<ClusterStageStatus, string> = {
  pending: '待执行',
  running: '进行中',
  blocked: '待批准',
  done: '已完成',
  failed: '失败',
  rejected: '已驳回',
};

/** 可点击回看的阶段状态：必须已产生过结果（running/pending 均不可回看） */
const FOCUSABLE_STATUSES: ReadonlyArray<ClusterStageStatus> = [
  'blocked',
  'done',
  'failed',
  'rejected',
];

export interface StageNode {
  status: ClusterStageStatus;
  result: ClusterStageResult | null;
  /** 本阶段最近一次执行耗时（ms，performance.now 计时） */
  durationMs: number | null;
  message: string | null;
  /** S17 审阅轨迹：append-only，重跑不删除；刷新即重置 */
  reviews: ClusterReviewRecord[];
}

export interface ClusterState {
  jobId: string;
  activeStageKey: ClusterStageKey;
  stages: Record<ClusterStageKey, StageNode>;
  finished: boolean;
}

export type ClusterAction =
  | { type: 'select_job'; jobId: string }
  | { type: 'run_start'; stageKey: ClusterStageKey }
  | {
      type: 'run_success';
      stageKey: ClusterStageKey;
      result: ClusterStageResult;
      durationMs: number;
    }
  | { type: 'run_failure'; stageKey: ClusterStageKey; message: string }
  | { type: 'approve'; stageKey: ClusterStageKey; at: number }
  | { type: 'reject'; stageKey: ClusterStageKey; reason: string; at: number }
  | { type: 'reset_chain' }
  | { type: 'focus_stage'; stageKey: ClusterStageKey };

function createStageNode(): StageNode {
  return { status: 'pending', result: null, durationMs: null, message: null, reviews: [] };
}

export function createInitialState(jobId: string): ClusterState {
  const stages = {} as Record<ClusterStageKey, StageNode>;
  CLUSTER_STAGE_KEYS.forEach((key) => {
    stages[key] = createStageNode();
  });
  return { jobId, activeStageKey: 'screen', stages, finished: false };
}

export function nextStageKey(stageKey: ClusterStageKey): ClusterStageKey | null {
  const index = CLUSTER_STAGE_KEYS.indexOf(stageKey);
  if (index < 0 || index === CLUSTER_STAGE_KEYS.length - 1) return null;
  return CLUSTER_STAGE_KEYS[index + 1];
}

/** S50 快速模式的目标阶段：第一个未签批（status !== 'done'）的阶段；五阶段全 done 时返回 null */
export function firstOpenStageKey(state: ClusterState): ClusterStageKey | null {
  return CLUSTER_STAGE_KEYS.find((key) => state.stages[key].status !== 'done') ?? null;
}

/** S50 快速模式必须交回人工的停止原因：完成、在途、失败、驳回 */
export type ClusterAutoStopReason =
  | 'finished'
  | 'stage_running'
  | 'stage_failed'
  | 'stage_rejected';

/**
 * S50 快速模式（自动签批）的单步决策：组件层按此结论下发动作。
 * kind='run'     → 阶段尚未执行，必须先真实下发一次阶段请求；
 * kind='approve' → 阶段已停在 blocked（已产出真实结果），自动签批并继续；
 * kind='stop'    → 完成或需人工介入，立即退出快速模式。
 * 铁律：approve 只在 blocked 出现，pending 一律先 run，因此快速模式不可能跳过真实执行。
 */
export type ClusterAutoStep =
  | { kind: 'run'; stageKey: ClusterStageKey }
  | { kind: 'approve'; stageKey: ClusterStageKey }
  | { kind: 'stop'; reason: ClusterAutoStopReason; stageKey: ClusterStageKey | null };

export function nextAutoApproveStep(state: ClusterState): ClusterAutoStep {
  if (state.finished) return { kind: 'stop', reason: 'finished', stageKey: null };
  const stageKey = firstOpenStageKey(state);
  // 防御：finished 未置位但五阶段全 done 时同样视为完成，绝不重复签批
  if (!stageKey) return { kind: 'stop', reason: 'finished', stageKey: null };

  const status = state.stages[stageKey].status;
  if (status === 'pending') return { kind: 'run', stageKey };
  if (status === 'blocked') return { kind: 'approve', stageKey };
  if (status === 'running') return { kind: 'stop', reason: 'stage_running', stageKey };
  if (status === 'failed') return { kind: 'stop', reason: 'stage_failed', stageKey };
  // rejected：驳回语义只属于人工，快速模式不得自动重跑或跳过
  return { kind: 'stop', reason: 'stage_rejected', stageKey };
}

/** S17 审阅时间格式化：纯函数、本地时区、零环境依赖，固定时间戳断言可重放 */
export function formatReviewTime(at: number): string {
  const date = new Date(at);
  const pad = (value: number): string => (value < 10 ? `0${value}` : `${value}`);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

export function clusterReducer(state: ClusterState, action: ClusterAction): ClusterState {
  switch (action.type) {
    case 'select_job':
      return createInitialState(action.jobId);

    case 'run_start': {
      const node = state.stages[action.stageKey];
      return {
        ...state,
        activeStageKey: action.stageKey,
        stages: {
          ...state.stages,
          // reviews 原样保留：重跑不删除审阅轨迹
          [action.stageKey]: { ...node, status: 'running', message: null },
        },
      };
    }

    case 'run_success': {
      const node = state.stages[action.stageKey];
      const failed = action.result.status === 'failed';
      return {
        ...state,
        stages: {
          ...state.stages,
          [action.stageKey]: {
            ...node,
            status: failed ? 'failed' : 'blocked',
            result: action.result,
            durationMs: action.durationMs,
            message: failed ? action.result.error?.message ?? '阶段引擎执行失败' : null,
            // reviews 不在此处覆盖：重跑后历史审阅记录继续保留
          },
        },
      };
    }

    case 'run_failure': {
      const node = state.stages[action.stageKey];
      return {
        ...state,
        stages: {
          ...state.stages,
          [action.stageKey]: {
            ...node,
            status: 'failed',
            durationMs: node.durationMs,
            message: action.message,
          },
        },
      };
    }

    case 'approve': {
      const node = state.stages[action.stageKey];
      // 门禁：只有停在 blocked 的阶段可被批准，其余状态一律返回同一引用
      if (node.status !== 'blocked') return state;
      const review: ClusterReviewRecord = {
        stageKey: action.stageKey,
        decision: 'approved',
        reason: null,
        at: action.at,
      };
      const next = nextStageKey(action.stageKey);
      return {
        ...state,
        activeStageKey: next ?? action.stageKey,
        finished: next === null,
        stages: {
          ...state.stages,
          [action.stageKey]: {
            ...node,
            status: 'done',
            message: null,
            reviews: [...node.reviews, review],
          },
        },
      };
    }

    case 'reject': {
      const node = state.stages[action.stageKey];
      const reason = action.reason.trim();
      // 双保险：UI 禁用按钮之外，reducer 再次守卫；非 blocked 或理由不足均原样返回
      if (node.status !== 'blocked' || reason.length < 2) return state;

      const review: ClusterReviewRecord = {
        stageKey: action.stageKey,
        decision: 'rejected',
        reason,
        at: action.at,
      };
      const rejectIndex = CLUSTER_STAGE_KEYS.indexOf(action.stageKey);

      // 后序节点级联回 pending 并清空审阅记录（顺序门禁下本应未启动，此处为防御性约束）
      const stages = { ...state.stages };
      CLUSTER_STAGE_KEYS.forEach((key, index) => {
        if (index > rejectIndex) {
          stages[key] = createStageNode();
        }
      });
      stages[action.stageKey] = {
        ...node,
        status: 'rejected',
        message: null,
        reviews: [...node.reviews, review],
      };

      return {
        ...state,
        // 任一处驳回都保证整条链路未完成
        finished: false,
        activeStageKey: action.stageKey,
        stages,
      };
    }

    case 'reset_chain':
      // 同岗位回到五阶段全 pending：与 createInitialState 等价的全新结构
      return createInitialState(state.jobId);

    case 'focus_stage': {
      // 仅允许回看已产生过结果的阶段；未到达阶段或重复聚焦返回同一引用
      if (!canFocusStage(state, action.stageKey)) return state;
      if (state.activeStageKey === action.stageKey) return state;
      // 只切换激活阶段，stages 引用保持不变、不触发任何请求
      return { ...state, activeStageKey: action.stageKey };
    }

    default:
      return state;
  }
}

/** S17 阶段回看守卫：只有 blocked/done/failed/rejected 阶段可点击回看 */
export function canFocusStage(state: ClusterState, stageKey: ClusterStageKey): boolean {
  return FOCUSABLE_STATUSES.includes(state.stages[stageKey].status);
}

/** S17 读取某阶段审阅轨迹（返回数组原引用，组件按入列顺序渲染时间线） */
export function getStageReviews(state: ClusterState, stageKey: ClusterStageKey): ClusterReviewRecord[] {
  return state.stages[stageKey].reviews;
}

/** S17 已批准阶段数：只数 status==='done'（done 必经 approved 审阅记录） */
export function countApprovedStages(state: ClusterState): number {
  return CLUSTER_STAGE_KEYS.filter((key) => state.stages[key].status === 'done').length;
}

/** 已执行过的阶段数：blocked/done/failed/rejected 都算「跑过」，pending/running 不算 */
export function countFinishedStages(state: ClusterState): number {
  return CLUSTER_STAGE_KEYS.filter((key) => {
    const status = state.stages[key].status;
    return (
      status === 'blocked' ||
      status === 'done' ||
      status === 'failed' ||
      status === 'rejected'
    );
  }).length;
}

/** S50 待签批阶段数（status !== 'done'）：快速模式按钮「剩余 N 阶段」的唯一口径 */
export function countRemainingStages(state: ClusterState): number {
  return CLUSTER_STAGE_KEYS.filter((key) => state.stages[key].status !== 'done').length;
}

/** 任一已完成阶段处于降级态时，整体展示离线快照徽标 */
export function isOverallDegraded(state: ClusterState): boolean {
  return CLUSTER_STAGE_KEYS.some((key) => state.stages[key].result?.degraded === true);
}
