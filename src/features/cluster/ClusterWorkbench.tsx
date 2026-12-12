import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ClusterBlueprint, ClusterStageKey, Job, JobCatalogResponse } from '@/types';
import { fetchClusterBlueprint, fetchJobs, runClusterStage } from '@/lib/api';
import {
  clusterReducer,
  createInitialState,
  nextAutoApproveStep,
  nextStageKey,
} from './clusterReducer';
import { buildClusterJobOptions } from './clusterConstants';
import { ClusterRunBar } from './ClusterRunBar';
import { ClusterSteps } from './ClusterSteps';
import { ClusterAgentCard } from './ClusterAgentCard';
import { ClusterGate } from './ClusterGate';
import { BattlePackPanel } from './BattlePackPanel';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';

export interface ClusterLaunchSignal {
  jobId: string;
  at: number;
}

interface ClusterWorkbenchProps {
  /** 岗位抽屉「启动决策集群」按钮发来的带参切换信号 */
  launchSignal: ClusterLaunchSignal | null;
}

export function ClusterWorkbench({ launchSignal }: ClusterWorkbenchProps) {
  // jobId 初始为空串：聚合目录到达后再按默认规则 select_job，未选中前不发任何集群请求
  const [state, dispatch] = useReducer(clusterReducer, '', createInitialState);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [blueprint, setBlueprint] = useState<ClusterBlueprint | null>(null);
  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [blueprintError, setBlueprintError] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  // S50 快速模式：仅内存态开关，默认关闭即逐阶段人工签批；不写 localStorage、不新增路由
  const [autoApprove, setAutoApprove] = useState(false);
  const [autoNotice, setAutoNotice] = useState<string | null>(null);
  const inflightRef = useRef(false);

  // S17 聚合岗位目录：挂载时调 fetchJobs()，cancelled-flag 三态范式与 JobPool 一致
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    fetchJobs()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response);
        setJobs(response.items);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCatalogError(err instanceof Error ? err.message : '岗位目录加载失败');
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const selectedJob = jobs.find((job) => job.id === state.jobId) ?? null;
  const isRemote = selectedJob?.origin?.kind === 'remote';
  // S47：下拉文本统一由纯函数压缩，value 仍是原始 jobId（提交给引擎的身份不变）
  const jobOptions = useMemo(() => buildClusterJobOptions(jobs), [jobs]);
  const selectedOption = jobOptions.find((option) => option.jobId === state.jobId) ?? null;

  // 默认选中：JOB-001 优先 → 第一个非远程岗 → 第一项；仅当当前 jobId 不在目录中时兜底，不覆盖用户选择
  useEffect(() => {
    if (jobs.length === 0) return;
    if (jobs.some((job) => job.id === state.jobId)) return;
    const preferred =
      jobs.find((job) => job.id === 'JOB-001') ??
      jobs.find((job) => job.origin?.kind !== 'remote') ??
      jobs[0];
    if (!preferred) return;
    setEvidenceOpen(false);
    setRejectReason('');
    dispatch({ type: 'select_job', jobId: preferred.id });
  }, [jobs, state.jobId]);

  // 岗位抽屉入口：收到信号后切换岗位并重置整条流水线（信号只可能携带种子岗 id）
  useEffect(() => {
    if (launchSignal) {
      setEvidenceOpen(false);
      setRejectReason('');
      // S50 换岗后快速模式不可跨岗位延续，必须回落到默认的逐阶段人工签批
      setAutoApprove(false);
      setAutoNotice(null);
      dispatch({ type: 'select_job', jobId: launchSignal.jobId });
    }
    // 仅在信号时间戳变化时响应，避免普通重渲染重复重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchSignal?.at]);

  // 蓝图随岗位拉取：远程岗/未选中岗直接跳过，保证不发出任何 /api/cluster/* 请求（含 404）
  useEffect(() => {
    if (!selectedJob || isRemote) {
      setBlueprint(null);
      setBlueprintLoading(false);
      setBlueprintError(null);
      return;
    }
    let cancelled = false;
    setBlueprintLoading(true);
    setBlueprintError(null);
    fetchClusterBlueprint(state.jobId)
      .then((res) => {
        if (!cancelled) setBlueprint(res.item);
      })
      .catch((err: unknown) => {
        if (!cancelled) setBlueprintError(err instanceof Error ? err.message : '集群蓝图加载失败');
      })
      .finally(() => {
        if (!cancelled) setBlueprintLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [state.jobId, selectedJob, isRemote]);

  // 切换回看/推进阶段时清空驳回草稿，避免理由串台
  useEffect(() => {
    setRejectReason('');
  }, [state.activeStageKey]);

  async function executeStage(stageKey: ClusterStageKey) {
    // 防并发：门禁未批准前绝不自动下发，手动连点也只保留一个在途请求
    if (inflightRef.current) return;
    inflightRef.current = true;
    setEvidenceOpen(false);
    const startedAt = performance.now();
    dispatch({ type: 'run_start', stageKey });
    try {
      const res = await runClusterStage(state.jobId, stageKey);
      // S10 引导埋点 s3：任一阶段 run 返回 done 即打勾，失败不打勾，不改变集群状态机
      if (res.item.status === 'done') {
        markOnboardingStep('s3_cluster');
      }
      dispatch({
        type: 'run_success',
        stageKey,
        result: res.item,
        durationMs: Math.round(performance.now() - startedAt),
      });
    } catch (err: unknown) {
      dispatch({
        type: 'run_failure',
        stageKey,
        message: err instanceof Error ? err.message : '阶段请求失败',
      });
    } finally {
      inflightRef.current = false;
    }
  }

  function approveStage(stageKey: ClusterStageKey) {
    // 与 reducer 守卫一致：非 blocked 阶段绝不推进，避免无效 approve 后误发下一阶段请求
    if (state.stages[stageKey].status !== 'blocked') return;
    dispatch({ type: 'approve', stageKey, at: Date.now() });
    const next = nextStageKey(stageKey);
    if (next) {
      void executeStage(next);
    }
  }

  function handleApprove() {
    approveStage(state.activeStageKey);
  }

  function handleReject() {
    const current = state.activeStageKey;
    const reason = rejectReason.trim();
    // 双保险：按钮禁用之外再守一次，reducer 也会拒绝不合规 action
    if (reason.length < 2) return;
    dispatch({ type: 'reject', stageKey: current, reason, at: Date.now() });
    setRejectReason('');
    setEvidenceOpen(false);
  }

  function handleResetChain() {
    const confirmed = window.confirm(
      '确认重置本岗位的决策链路？五阶段将全部回到待执行，审阅轨迹会清空且不可恢复。',
    );
    if (!confirmed) return;
    // S50 重置后回到五阶段全待执行，快速模式必须同步关闭，否则会立刻自动重跑整条链路
    setAutoApprove(false);
    setAutoNotice(null);
    dispatch({ type: 'reset_chain' });
    setEvidenceOpen(false);
    setRejectReason('');
  }

  function handleJobChange(event: React.ChangeEvent<HTMLSelectElement>) {
    setEvidenceOpen(false);
    setRejectReason('');
    // S50 换岗即回到默认的逐阶段人工签批
    setAutoApprove(false);
    setAutoNotice(null);
    dispatch({ type: 'select_job', jobId: event.target.value });
  }

  function handleFocusStage(stageKey: ClusterStageKey) {
    // 回看只切 activeStageKey，reducer 守卫 pending/running，组件层不发任何请求
    setEvidenceOpen(false);
    dispatch({ type: 'focus_stage', stageKey });
  }

  function handleToggleAuto() {
    const next = !autoApprove;
    setAutoApprove(next);
    setAutoNotice(
      next
        ? '已开启快速模式：剩余阶段自动签批，每段仍真实执行并写入审阅轨迹；随时可退回逐阶段。'
        : '已退回逐阶段签批：在途阶段跑完会停在门禁，等你人工签批。',
    );
  }

  // S50 快速模式驱动：每一步都按 nextAutoApproveStep 的纯函数结论执行。
  // pending 先真实下发阶段请求，只有 blocked（已拿到真实结果）才自动签批，
  // 因此快速模式无法跳过任何一个阶段，也不会伪造阶段结果。
  useEffect(() => {
    if (!autoApprove) return;
    const step = nextAutoApproveStep(state);
    if (step.kind === 'run') {
      void executeStage(step.stageKey);
      return;
    }
    if (step.kind === 'approve') {
      approveStage(step.stageKey);
      return;
    }
    // 在途请求未回来：保持快速模式，等 run_success 落到 blocked 后本 effect 自然重入
    if (step.reason === 'stage_running') return;
    // 完成或需人工介入（失败/驳回）：退出快速模式并如实说明原因
    setAutoApprove(false);
    if (step.reason === 'finished') {
      setAutoNotice('自动签批已完成：五阶段均按真实引擎逐段执行并签批，备战包已生成。');
      return;
    }
    const role =
      blueprint?.stages.find((item) => item.stageKey === step.stageKey)?.role ?? '当前阶段';
    setAutoNotice(
      step.reason === 'stage_failed'
        ? `自动签批已暂停：「${role}」执行失败，请重试本阶段后再继续。`
        : `自动签批已暂停：「${role}」已驳回，重跑后请重新提交门禁签批。`,
    );
    // executeStage/approveStage 每次渲染身份都变，但行为只依赖 state 快照；
    // 本 effect 只应在 autoApprove 或 state 变化时重入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoApprove, state]);

  const activeStageKey = state.activeStageKey;
  const activeMeta = blueprint?.stages.find((item) => item.stageKey === activeStageKey) ?? null;
  const activeNode = state.stages[activeStageKey];
  const isLast = nextStageKey(activeStageKey) === null;
  const hasEvidence = (activeNode.result?.evidenceRefs.length ?? 0) > 0;

  return (
    <section className="cluster-workbench">
      <div className="cluster-head-row">
        <div className="cluster-head">
          <h2>求职决策 Agent 集群</h2>
          <p>主决策官按序调度五个子角色，每个阶段停在门禁：默认由你逐段人工签批，也可开快速模式自动签批；全程证据可回溯。</p>
        </div>
        {selectedJob && !isRemote && (
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary cluster-reset-btn"
            onClick={handleResetChain}
          >
            重置本岗位链路
          </button>
        )}
      </div>

      <div className="cluster-job-selector">
        <label htmlFor="cluster-job-select">选择岗位</label>
        {/* S47：远程岗位标题可能是 199 字符的岗位串，选项文本压缩为「公司 · 岗位首项 等 N 项」，
            完整信息（岗位全称 · 公司（id）· 来源）保留在 title 属性与下方展示区 */}
        <select
          id="cluster-job-select"
          className="filter-select"
          value={state.jobId}
          onChange={handleJobChange}
          disabled={catalogLoading || jobs.length === 0}
          title={selectedOption?.fullText}
        >
          {jobOptions.map((option) => (
            <option key={option.jobId} value={option.jobId} title={option.fullText}>
              {option.label}
            </option>
          ))}
        </select>
        {selectedJob && (
          <span className="cluster-job-meta">
            {selectedJob.city} · {selectedJob.educationRequired} · {selectedJob.cohortRequired}
            {isRemote && (
              <span className="cluster-job-origin-tag">{selectedJob.origin?.sourceLabel}</span>
            )}
          </span>
        )}
        {selectedOption && (
          <p className="cluster-job-full-title" title={selectedOption.fullText}>
            当前岗位完整名称：{selectedOption.fullText}
          </p>
        )}
      </div>

      {catalogLoading && (
        <div className="cluster-panel-placeholder drawer-status">正在聚合岗位目录…</div>
      )}

      {!catalogLoading && catalogError && (
        <div className="cluster-panel-placeholder drawer-status drawer-status-error" role="alert">
          <p>{catalogError}</p>
          <button type="button" className="filter-reset" onClick={() => setReloadTick((tick) => tick + 1)}>
            重新加载
          </button>
        </div>
      )}

      {!catalogLoading && !catalogError && (
        <>
          {catalog?.degraded === true && (
            <div className="catalog-banner catalog-banner-warn" role="status">
              <strong>远程校招源暂不可用</strong>
              <span>当前展示本地虚构快照岗位，远程服务恢复后将自动重新聚合。</span>
            </div>
          )}

          {isRemote ? (
            <div className="cluster-isolate-card" role="status">
              <h3>真实校招岗暂不进入决策引擎</h3>
              <p>
                该岗位来自远程校招源（实习面经看板）。按当前版本边界，决策集群、评分与备战包仅面向本地虚构校招
                JD（JOB-001 ~ JOB-005）开放；远程岗位请使用详情抽屉中的官方外链直接投递。
              </p>
              <p className="cluster-isolate-guide">
                请在上方「选择岗位」中切换到虚构校招岗位体验五角色门禁链路。
              </p>
            </div>
          ) : (
            <>
              {blueprintLoading && (
                <div className="cluster-panel-placeholder drawer-status">正在加载集群蓝图…</div>
              )}
              {blueprintError && (
                <div className="cluster-panel-placeholder drawer-status drawer-status-error" role="alert">
                  {blueprintError}
                </div>
              )}

              {!blueprintLoading && !blueprintError && blueprint && (
                <>
                  <ClusterRunBar
                    blueprint={blueprint}
                    state={state}
                    autoApprove={autoApprove}
                    autoNotice={autoNotice}
                    onToggleAuto={handleToggleAuto}
                  />

                  <div className="cluster-layout">
                    <ClusterSteps blueprint={blueprint} state={state} onFocusStage={handleFocusStage} />

                    <div className="cluster-main">
                      {activeMeta && (
                        <>
                          <ClusterAgentCard
                            stage={activeMeta}
                            node={activeNode}
                            evidenceOpen={evidenceOpen}
                            autoApprove={autoApprove}
                            onToggleEvidence={() => setEvidenceOpen((prev) => !prev)}
                          />
                          <ClusterGate
                            key={activeStageKey}
                            node={activeNode}
                            isLast={isLast}
                            hasEvidence={hasEvidence}
                            evidenceOpen={evidenceOpen}
                            rejectReason={rejectReason}
                            onRejectReasonChange={setRejectReason}
                            onApprove={handleApprove}
                            onReject={handleReject}
                            onRun={() => void executeStage(activeStageKey)}
                            onToggleEvidence={() => setEvidenceOpen((prev) => !prev)}
                          />
                        </>
                      )}

                      {state.finished && <BattlePackPanel jobId={state.jobId} />}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export default ClusterWorkbench;
