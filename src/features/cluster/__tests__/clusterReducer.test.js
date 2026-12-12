// S17 决策集群 reducer 纯逻辑测试：node 环境；时间戳/id 全部显式注入，断言可重放。
// 范式参照 src/features/assistant/__tests__/assistantReducer.test.js。
import { describe, expect, it } from 'vitest';
import {
  CLUSTER_STAGE_KEYS,
  canFocusStage,
  clusterReducer,
  countApprovedStages,
  countFinishedStages,
  countRemainingStages,
  createInitialState,
  firstOpenStageKey,
  formatReviewTime,
  getStageReviews,
  isOverallDegraded,
  nextAutoApproveStep,
  nextStageKey,
} from '../clusterReducer';

function doneResult(stageKey) {
  return {
    stageKey,
    role: '测试角色',
    status: 'done',
    degraded: false,
    degradeReason: null,
    output: { ok: true },
    evidenceRefs: [],
  };
}

function failedResult(stageKey) {
  return {
    stageKey,
    role: '测试角色',
    status: 'failed',
    degraded: false,
    degradeReason: 'stage_engine_error',
    output: null,
    evidenceRefs: [],
    error: { code: 'stage_engine_error', message: '引擎执行失败' },
  };
}

/** 驱动某阶段 run_start → run_success(done)，停在 blocked 等待签批 */
function runToBlocked(state, stageKey, durationMs = 120) {
  state = clusterReducer(state, { type: 'run_start', stageKey });
  state = clusterReducer(state, {
    type: 'run_success',
    stageKey,
    result: doneResult(stageKey),
    durationMs,
  });
  return state;
}

/** 直接构造各阶段指定状态的 state，用于守卫类用例 */
function stateWithStatuses(jobId, statuses) {
  const state = createInitialState(jobId);
  CLUSTER_STAGE_KEYS.forEach((key, index) => {
    if (statuses[index]) {
      state.stages[key] = { ...state.stages[key], status: statuses[index] };
    }
  });
  return state;
}

describe('初始状态', () => {
  it('五阶段全 pending、激活 screen、finished=false、reviews 全空', () => {
    const state = createInitialState('JOB-001');
    expect(state.jobId).toBe('JOB-001');
    expect(state.activeStageKey).toBe('screen');
    expect(state.finished).toBe(false);
    CLUSTER_STAGE_KEYS.forEach((key) => {
      expect(state.stages[key].status).toBe('pending');
      expect(state.stages[key].result).toBeNull();
      expect(state.stages[key].durationMs).toBeNull();
      expect(state.stages[key].message).toBeNull();
      expect(state.stages[key].reviews).toEqual([]);
    });
  });
});

describe('run 生命周期', () => {
  it('run_start 进入 running 并清空 message，reviews 字段已初始化', () => {
    const initial = createInitialState('JOB-001');
    const next = clusterReducer(initial, { type: 'run_start', stageKey: 'screen' });
    expect(next.stages.screen.status).toBe('running');
    expect(next.stages.screen.message).toBeNull();
    expect(next.activeStageKey).toBe('screen');
  });

  it('run_success(done) 停在 blocked 并落盘结果与耗时', () => {
    let state = createInitialState('JOB-001');
    state = clusterReducer(state, { type: 'run_start', stageKey: 'screen' });
    state = clusterReducer(state, {
      type: 'run_success',
      stageKey: 'screen',
      result: doneResult('screen'),
      durationMs: 240,
    });
    expect(state.stages.screen.status).toBe('blocked');
    expect(state.stages.screen.result.status).toBe('done');
    expect(state.stages.screen.durationMs).toBe(240);
    expect(state.stages.screen.message).toBeNull();
  });

  it('run_success(failed) 收敛为 failed 并写入引擎错误 message', () => {
    let state = createInitialState('JOB-001');
    state = clusterReducer(state, { type: 'run_start', stageKey: 'screen' });
    state = clusterReducer(state, {
      type: 'run_success',
      stageKey: 'screen',
      result: failedResult('screen'),
      durationMs: 80,
    });
    expect(state.stages.screen.status).toBe('failed');
    expect(state.stages.screen.message).toBe('引擎执行失败');
  });

  it('run_failure 进入 failed 并保留请求错误 message', () => {
    let state = createInitialState('JOB-001');
    state = clusterReducer(state, { type: 'run_start', stageKey: 'screen' });
    state = clusterReducer(state, {
      type: 'run_failure',
      stageKey: 'screen',
      message: '请求失败（500）',
    });
    expect(state.stages.screen.status).toBe('failed');
    expect(state.stages.screen.message).toBe('请求失败（500）');
  });
});

describe('approve 正向链', () => {
  it('连续五次批准后 finished=true、五节点 done、每节点一条 approved 记录且 at 依次注入', () => {
    let state = createInitialState('JOB-001');
    CLUSTER_STAGE_KEYS.forEach((key, index) => {
      state = runToBlocked(state, key);
      state = clusterReducer(state, { type: 'approve', stageKey: key, at: 1000 + index });
    });

    expect(state.finished).toBe(true);
    CLUSTER_STAGE_KEYS.forEach((key, index) => {
      const node = state.stages[key];
      expect(node.status).toBe('done');
      expect(node.reviews).toHaveLength(1);
      expect(node.reviews[0].decision).toBe('approved');
      expect(node.reviews[0].reason).toBeNull();
      expect(node.reviews[0].at).toBe(1000 + index);
    });
    expect(state.activeStageKey).toBe('track');
  });
});

describe('approve 守卫', () => {
  it('对 pending/running/done/failed/rejected 调 approve 均返回同一引用', () => {
    const statuses = ['pending', 'running', 'done', 'failed', 'rejected'];
    statuses.forEach((status) => {
      const state = stateWithStatuses('JOB-001', [status]);
      const before = state;
      const next = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 999 });
      expect(Object.is(next, before)).toBe(true);
      expect(state.stages.screen.reviews).toEqual([]);
    });
  });

  it('blocked 批准后推进下一阶段并写入 approved 记录', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 1234 });
    expect(state.stages.screen.status).toBe('done');
    expect(state.stages.screen.reviews[0]).toMatchObject({ decision: 'approved', at: 1234 });
    expect(state.activeStageKey).toBe('diagnose');
    expect(state.finished).toBe(false);
  });
});

describe('reject 驳回与级联重置', () => {
  it('blocked 驳回：当前节点 rejected + 记录落盘（trim 存储）+ 后序级联 pending + 前序 done 不受影响', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 100 });
    state = runToBlocked(state, 'diagnose');

    state = clusterReducer(state, {
      type: 'reject',
      stageKey: 'diagnose',
      reason: '  证据不足，请重跑  ',
      at: 200,
    });

    // 当前节点：rejected + 驳回记录（trim 后原文）
    expect(state.stages.diagnose.status).toBe('rejected');
    expect(state.stages.diagnose.reviews).toHaveLength(1);
    expect(state.stages.diagnose.reviews[0]).toMatchObject({
      stageKey: 'diagnose',
      decision: 'rejected',
      reason: '证据不足，请重跑',
      at: 200,
    });
    // 前序已批准节点不受影响
    expect(state.stages.screen.status).toBe('done');
    expect(state.stages.screen.reviews).toHaveLength(1);
    expect(state.stages.screen.reviews[0].decision).toBe('approved');
    // 后序节点级联回 pending 且审阅记录清空
    (['plan', 'interview', 'track']).forEach((key) => {
      expect(state.stages[key].status).toBe('pending');
      expect(state.stages[key].reviews).toEqual([]);
      expect(state.stages[key].result).toBeNull();
    });
    expect(state.finished).toBe(false);
    expect(state.activeStageKey).toBe('diagnose');
  });

  it('空白/单字符理由返回同一引用且不产生记录', () => {
    const state = runToBlocked(createInitialState('JOB-001'), 'screen');
    ['', '   ', 'a', ' a '].forEach((reason) => {
      const next = clusterReducer(state, { type: 'reject', stageKey: 'screen', reason, at: 300 });
      expect(Object.is(next, state)).toBe(true);
    });
    expect(state.stages.screen.status).toBe('blocked');
    expect(state.stages.screen.reviews).toEqual([]);
  });

  it('非 blocked 状态 reject 一律返回同一引用', () => {
    const statuses = ['pending', 'running', 'done', 'failed', 'rejected'];
    statuses.forEach((status) => {
      const state = stateWithStatuses('JOB-001', [status]);
      const next = clusterReducer(state, {
        type: 'reject',
        stageKey: 'screen',
        reason: '理由足够充分',
        at: 301,
      });
      expect(Object.is(next, state)).toBe(true);
    });
  });
});

describe('重跑保留审阅轨迹', () => {
  it('rejected → run_start → run_success 后回到 blocked，旧驳回记录保留、新结果覆盖', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, {
      type: 'reject',
      stageKey: 'screen',
      reason: '理由不够充分',
      at: 400,
    });
    expect(state.stages.screen.status).toBe('rejected');

    state = clusterReducer(state, { type: 'run_start', stageKey: 'screen' });
    expect(state.stages.screen.status).toBe('running');

    state = clusterReducer(state, {
      type: 'run_success',
      stageKey: 'screen',
      result: doneResult('screen'),
      durationMs: 300,
    });
    expect(state.stages.screen.status).toBe('blocked');
    expect(state.stages.screen.durationMs).toBe(300);
    // append-only：历史驳回记录仍在，且未被新执行覆盖
    expect(state.stages.screen.reviews).toHaveLength(1);
    expect(state.stages.screen.reviews[0].decision).toBe('rejected');
    expect(state.stages.screen.reviews[0].reason).toBe('理由不够充分');
  });
});

describe('reset_chain 链路重置', () => {
  it('半程状态重置后与 createInitialState(同 jobId) 逐字段相等', () => {
    let state = runToBlocked(createInitialState('JOB-002'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 500 });
    state = runToBlocked(state, 'diagnose');

    const reset = clusterReducer(state, { type: 'reset_chain' });
    expect(reset).toEqual(createInitialState('JOB-002'));
    expect(reset.jobId).toBe('JOB-002');
  });
});

describe('select_job 切换岗位', () => {
  it('新 jobId 触发全链重置', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'select_job', jobId: 'JOB-003' });
    expect(state).toEqual(createInitialState('JOB-003'));
  });
});

describe('focus_stage 阶段回看', () => {
  it('pending 阶段不可聚焦，返回同一引用', () => {
    const state = createInitialState('JOB-001');
    const next = clusterReducer(state, { type: 'focus_stage', stageKey: 'plan' });
    expect(Object.is(next, state)).toBe(true);
  });

  it('running 阶段不可聚焦，返回同一引用', () => {
    const state = stateWithStatuses('JOB-001', ['running']);
    const next = clusterReducer(state, { type: 'focus_stage', stageKey: 'screen' });
    expect(Object.is(next, state)).toBe(true);
  });

  it('blocked/done 可聚焦且只改 activeStageKey，stages 引用不变、不触发其它字段变化', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 600 });
    // approve 后激活阶段自动推进到 diagnose，回看 screen（done）
    const stagesRef = state.stages;
    const next = clusterReducer(state, { type: 'focus_stage', stageKey: 'screen' });
    expect(next).not.toBe(state);
    expect(next.activeStageKey).toBe('screen');
    expect(next.stages).toBe(stagesRef);
    expect(next.finished).toBe(state.finished);
    expect(next.jobId).toBe(state.jobId);

    // 重复聚焦同一阶段返回同一引用
    expect(Object.is(clusterReducer(next, { type: 'focus_stage', stageKey: 'screen' }), next)).toBe(true);
  });
});

describe('纯选择器', () => {
  it('canFocusStage 仅 blocked/done/failed/rejected 为真', () => {
    const state = stateWithStatuses('JOB-001', [
      'pending',
      'running',
      'blocked',
      'failed',
      'rejected',
    ]);
    expect(canFocusStage(state, 'screen')).toBe(false);
    expect(canFocusStage(state, 'diagnose')).toBe(false);
    expect(canFocusStage(state, 'plan')).toBe(true);
    expect(canFocusStage(state, 'interview')).toBe(true);
    expect(canFocusStage(state, 'track')).toBe(true);
  });

  it('getStageReviews 返回对应阶段的审阅记录数组，无记录时为空数组', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    expect(getStageReviews(state, 'screen')).toEqual([]);
    state = clusterReducer(state, { type: 'reject', stageKey: 'screen', reason: '需要补充证据', at: 700 });
    const reviews = getStageReviews(state, 'screen');
    expect(reviews).toHaveLength(1);
    expect(reviews[0].decision).toBe('rejected');
    expect(getStageReviews(state, 'plan')).toEqual([]);
  });

  it('countApprovedStages 只数 done，countFinishedStages 含 blocked/failed/rejected', () => {
    const state = stateWithStatuses('JOB-001', [
      'done',
      'rejected',
      'blocked',
      'failed',
      'pending',
    ]);
    expect(countApprovedStages(state)).toBe(1);
    expect(countFinishedStages(state)).toBe(4);
  });

  it('isOverallDegraded 与 nextStageKey 行为不回归', () => {
    const state = createInitialState('JOB-001');
    expect(isOverallDegraded(state)).toBe(false);
    expect(nextStageKey('screen')).toBe('diagnose');
    expect(nextStageKey('track')).toBeNull();
  });
});

describe('formatReviewTime 纯函数', () => {
  it('固定时间戳输出稳定的本地 YYYY-MM-DD HH:mm 字符串', () => {
    const at = new Date(2026, 11, 9, 17, 30).getTime();
    expect(formatReviewTime(at)).toBe('2026-12-09 17:30');
  });

  it('单位数月日时分自动补零', () => {
    const at = new Date(2026, 0, 5, 8, 7).getTime();
    expect(formatReviewTime(at)).toBe('2026-01-05 08:07');
  });
});

describe('S50 快速模式单步决策 nextAutoApproveStep', () => {
  it('初始状态先返回 run：阶段必须先真实执行，绝不允许直接签批', () => {
    const step = nextAutoApproveStep(createInitialState('JOB-001'));
    expect(step).toEqual({ kind: 'run', stageKey: 'screen' });
  });

  it('停在门禁（blocked）才返回 approve，且目标是该阶段', () => {
    const state = runToBlocked(createInitialState('JOB-001'), 'screen');
    expect(nextAutoApproveStep(state)).toEqual({ kind: 'approve', stageKey: 'screen' });
  });

  it('running 阶段返回 stop(stage_running)：结果未回来前不签批', () => {
    const state = stateWithStatuses('JOB-001', ['running']);
    expect(nextAutoApproveStep(state)).toEqual({
      kind: 'stop',
      reason: 'stage_running',
      stageKey: 'screen',
    });
  });

  it('failed 阶段返回 stop(stage_failed) 交回人工', () => {
    let state = createInitialState('JOB-001');
    state = clusterReducer(state, { type: 'run_start', stageKey: 'screen' });
    state = clusterReducer(state, {
      type: 'run_success',
      stageKey: 'screen',
      result: failedResult('screen'),
      durationMs: 60,
    });
    expect(nextAutoApproveStep(state)).toEqual({
      kind: 'stop',
      reason: 'stage_failed',
      stageKey: 'screen',
    });
  });

  it('rejected 阶段返回 stop(stage_rejected)：驳回语义只属于人工', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, {
      type: 'reject',
      stageKey: 'screen',
      reason: '证据不足',
      at: 800,
    });
    expect(nextAutoApproveStep(state)).toEqual({
      kind: 'stop',
      reason: 'stage_rejected',
      stageKey: 'screen',
    });
  });

  it('finished 后返回 stop(finished)，不重复签批', () => {
    let state = createInitialState('JOB-001');
    CLUSTER_STAGE_KEYS.forEach((key, index) => {
      state = runToBlocked(state, key);
      state = clusterReducer(state, { type: 'approve', stageKey: key, at: 900 + index });
    });
    expect(state.finished).toBe(true);
    expect(nextAutoApproveStep(state)).toEqual({
      kind: 'stop',
      reason: 'finished',
      stageKey: null,
    });
  });

  it('用户回看已完成阶段不打断推进：仍驱动第一个未签批阶段', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 950 });
    state = runToBlocked(state, 'diagnose');
    state = clusterReducer(state, { type: 'focus_stage', stageKey: 'screen' });
    expect(state.activeStageKey).toBe('screen');
    expect(nextAutoApproveStep(state)).toEqual({ kind: 'approve', stageKey: 'diagnose' });
  });
});

describe('S50 快速模式全链路（自动签批仍逐段真实执行）', () => {
  it('一次开启即跑完五阶段：每阶段真实执行一次、五条 approved 记录、finished=true', () => {
    let state = createInitialState('JOB-001');
    const runLog = [];
    let stopReason = null;

    // 模拟组件层驱动循环：run 时真实下发 run_start→run_success，approve 时才写签批记录
    for (let guard = 0; guard < 50; guard += 1) {
      const step = nextAutoApproveStep(state);
      if (step.kind === 'stop') {
        stopReason = step.reason;
        break;
      }
      if (step.kind === 'run') {
        runLog.push(step.stageKey);
        state = clusterReducer(state, { type: 'run_start', stageKey: step.stageKey });
        state = clusterReducer(state, {
          type: 'run_success',
          stageKey: step.stageKey,
          result: doneResult(step.stageKey),
          durationMs: 90,
        });
        continue;
      }
      // 铁律：approve 只能落在已产出真实结果并停在门禁的阶段
      expect(state.stages[step.stageKey].status).toBe('blocked');
      expect(state.stages[step.stageKey].result).not.toBeNull();
      state = clusterReducer(state, {
        type: 'approve',
        stageKey: step.stageKey,
        at: 2000 + runLog.length,
      });
    }

    expect(stopReason).toBe('finished');
    // 五个阶段各真实执行一次且顺序不变，证明快速模式没有「直接跳到完成」
    expect(runLog).toEqual(CLUSTER_STAGE_KEYS);
    expect(state.finished).toBe(true);
    CLUSTER_STAGE_KEYS.forEach((key) => {
      expect(state.stages[key].status).toBe('done');
      expect(state.stages[key].durationMs).toBe(90);
      expect(state.stages[key].reviews).toHaveLength(1);
      expect(state.stages[key].reviews[0].decision).toBe('approved');
    });
  });

  it('中途阶段执行失败即停止自动签批，后续阶段保持 pending 不越权推进', () => {
    let state = runToBlocked(createInitialState('JOB-001'), 'screen');
    state = clusterReducer(state, { type: 'approve', stageKey: 'screen', at: 3000 });
    state = clusterReducer(state, { type: 'run_start', stageKey: 'diagnose' });
    state = clusterReducer(state, {
      type: 'run_success',
      stageKey: 'diagnose',
      result: failedResult('diagnose'),
      durationMs: 70,
    });

    const step = nextAutoApproveStep(state);
    expect(step).toEqual({ kind: 'stop', reason: 'stage_failed', stageKey: 'diagnose' });
    // 失败不被自动重跑、后面三段也不会被跳过执行
    (['plan', 'interview', 'track']).forEach((key) => {
      expect(state.stages[key].status).toBe('pending');
      expect(state.stages[key].result).toBeNull();
    });
    expect(state.stages.diagnose.reviews).toEqual([]);
    expect(state.finished).toBe(false);
  });
});

describe('S50 待签批阶段口径', () => {
  it('firstOpenStageKey 返回第一个未 done 阶段，全 done 时返回 null', () => {
    expect(firstOpenStageKey(createInitialState('JOB-001'))).toBe('screen');
    const partial = stateWithStatuses('JOB-001', ['done', 'done', 'blocked', 'pending', 'pending']);
    expect(firstOpenStageKey(partial)).toBe('plan');
    const allDone = stateWithStatuses('JOB-001', ['done', 'done', 'done', 'done', 'done']);
    expect(firstOpenStageKey(allDone)).toBeNull();
  });

  it('countRemainingStages 只数未签批阶段，供快速模式按钮「剩余 N 阶段」使用', () => {
    expect(countRemainingStages(createInitialState('JOB-001'))).toBe(5);
    const partial = stateWithStatuses('JOB-001', ['done', 'done', 'blocked', 'failed', 'pending']);
    expect(countRemainingStages(partial)).toBe(3);
    const allDone = stateWithStatuses('JOB-001', ['done', 'done', 'done', 'done', 'done']);
    expect(countRemainingStages(allDone)).toBe(0);
  });
});
