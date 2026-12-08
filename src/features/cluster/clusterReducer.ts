// S7 集群前端状态机：useReducer 持有，刷新即重置（后端幂等，重跑代价低；不引入 localStorage）。
// 门禁铁律：阶段 done 后进入 blocked，必须等用户「批准并继续」才推进下一阶段，
// 未批准前任何 action 都不会自动下发下一阶段请求。
import type { ClusterStageKey, ClusterStageResult, ClusterStageStatus } from '@/types';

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
};

export interface StageNode {
  status: ClusterStageStatus;
  result: ClusterStageResult | null;
  /** 本阶段最近一次执行耗时（ms，performance.now 计时） */
  durationMs: number | null;
  message: string | null;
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
  | { type: 'approve'; stageKey: ClusterStageKey };

function createStageNode(): StageNode {
  return { status: 'pending', result: null, durationMs: null, message: null };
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
      // 门禁：只有停在 blocked 的阶段可被批准，其余状态一律忽略
      if (node.status !== 'blocked') return state;
      const next = nextStageKey(action.stageKey);
      return {
        ...state,
        activeStageKey: next ?? action.stageKey,
        finished: next === null,
        stages: {
          ...state.stages,
          [action.stageKey]: { ...node, status: 'done', message: null },
        },
      };
    }

    default:
      return state;
  }
}

/** 已产出结果的阶段数（blocked 待批准与 done 已完成都算执行完成） */
export function countFinishedStages(state: ClusterState): number {
  return CLUSTER_STAGE_KEYS.filter((key) => {
    const status = state.stages[key].status;
    return status === 'blocked' || status === 'done';
  }).length;
}

/** 任一已完成阶段处于降级态时，整体展示离线快照徽标 */
export function isOverallDegraded(state: ClusterState): boolean {
  return CLUSTER_STAGE_KEYS.some((key) => state.stages[key].result?.degraded === true);
}
