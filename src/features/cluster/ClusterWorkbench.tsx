import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ClusterBlueprint, ClusterStageKey, Job, JobCatalogResponse } from '@/types';
import { fetchClusterBlueprint, fetchJobs, runClusterStage } from '@/lib/api';
import {
  clusterReducer,
  createInitialState,
  nextAutoApproveStep,
  nextStageKey,
} from './clusterReducer';
import { ClusterRunBar } from './ClusterRunBar';
import { ClusterSteps } from './ClusterSteps';
import { ClusterAgentCard } from './ClusterAgentCard';
import { ClusterGate } from './ClusterGate';
import { ClusterJobSummary } from './ClusterJobSummary';
import { BattlePackPanel } from './BattlePackPanel';
import { JobPicker } from '@/components/jobPicker/JobPicker';
import { formatPickerJobSummary } from '@/components/jobPicker/jobPickerModel';
import { goToResume, readDecisionProfileReady } from '@/components/jobPicker/decisionContext';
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
  // S58 档案就绪：无档案时链路保留但不发任何阶段请求，顶部给出去简历页的 CTA
  const [profileReady] = useState(() => readDecisionProfileReady());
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

  // 默认选中：目录第一项；仅当当前 jobId 不在目录中时兜底，不覆盖用户选择
  useEffect(() => {
    if (jobs.length === 0) return;
    if (jobs.some((job) => job.id === state.jobId)) return;
    const preferred = jobs[0];
    if (!preferred) return;
    setEvidenceOpen(false);
    setRejectReason('');
    setAutoApprove(false);
    setAutoNotice(null);
    dispatch({ type: 'select_job', jobId: preferred.id });
  }, [jobs, state.jobId]);

  // 岗位抽屉入口：收到信号后切换岗位并重置整条流水线（信号携带真实岗位 id）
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

  // 蓝图随岗位拉取：真实岗位与夹具岗位同链路，未选中岗直接跳过，保证不发任何 /api/cluster/* 请求
  useEffect(() => {
    if (!selectedJob) {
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
  }, [state.jobId, selectedJob]);

  // 切换回看/推进阶段时清空驳回草稿，避免理由串台
  useEffect(() => {
    setRejectReason('');
  }, [state.activeStageKey]);

  async function executeStage(stageKey: ClusterStageKey) {
    // S58 无档案不发请求：服务端会返回 profile_required，前端提前锁定，绝不产出无依据评分
    if (!profileReady) return;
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

  function handleJobPicked(ids: string[]) {
    const nextJobId = ids[0];
    if (!nextJobId || nextJobId === state.jobId) return;
    setEvidenceOpen(false);
    setRejectReason('');
    // S50 换岗即回到默认的逐阶段人工签批
    setAutoApprove(false);
    setAutoNotice(null);
    dispatch({ type: 'select_job', jobId: nextJobId });
  }

  function handleFocusStage(stageKey: ClusterStageKey) {
    // 回看只切 activeStageKey，reducer 守卫 pending/running，组件层不发任何请求
    setEvidenceOpen(false);
    dispatch({ type: 'focus_stage', stageKey });
  }

  function handleToggleAuto() {
    if (!profileReady) return;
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
    // 档案缺失时不空转：立即退回人工模式，等档案完善后由用户重新开启
    if (!profileReady) {
      setAutoApprove(false);
      setAutoNotice('档案未完善，已退出快速模式；请先保存求职档案。');
      return;
    }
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
  }, [autoApprove, state, profileReady]);

  const activeStageKey = state.activeStageKey;
  const activeMeta = blueprint?.stages.find((item) => item.stageKey === activeStageKey) ?? null;
  const activeNode = state.stages[activeStageKey];
  const isLast = nextStageKey(activeStageKey) === null;
  const hasEvidence = (activeNode.result?.evidenceRefs.length ?? 0) > 0;
  const catalogCountText = (catalog?.count ?? jobs.length).toLocaleString('zh-CN');

  const jobPicker = useMemo(
    () => (
      <JobPicker
        mode="single"
        jobs={jobs}
        selectedIds={selectedJob ? [selectedJob.id] : []}
        onConfirm={handleJobPicked}
        triggerLabel={selectedJob ? formatPickerJobSummary(selectedJob) : '搜索并选择岗位'}
        triggerTitle={selectedJob?.title}
        triggerClassName="cluster-picker-trigger"
        ariaLabel="选择决策岗位"
        dialogTitle="选择要决策的岗位"
        disabled={catalogLoading || jobs.length === 0}
      />
    ),
    // handleJobPicked 只依赖当前 jobId，随 state.jobId 重算即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [jobs, selectedJob, catalogLoading, state.jobId],
  );

  return (
    <section className="cluster-workbench">
      <header className="decision-head">
        <div className="decision-head-copy">
          <h2>求职决策 Agent 集群</h2>
          <p>
            选一个真实岗位，五个子角色按序交接：筛选、诊断、方案、面试、追踪；每阶段停在门禁，由你签批后才继续。
          </p>
        </div>
        <div className="decision-head-actions">
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary"
            onClick={handleResetChain}
            disabled={!selectedJob}
          >
            重置本岗位链路
          </button>
        </div>
      </header>

      <div className="cluster-job-bar">
        <div className="cluster-job-bar-main">
          <span className="cluster-job-bar-label">已选岗位</span>
          {jobPicker}
        </div>
        <p className="cluster-job-bar-hint">
          从 <b>{catalogCountText}</b> 条岗位中按公司、岗位、城市、学历与招聘类型快速定位
        </p>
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
              <strong>招聘快照暂不可用</strong>
              <span>当前展示上次成功读取的岗位快照，恢复后将自动重新加载。</span>
            </div>
          )}

          {!selectedJob ? (
            <div className="decision-empty">
              <h3>先选择一个岗位</h3>
              <p>
                岗位目录已就绪，从上方「已选岗位」条搜索并选定一个岗位，即可启动五阶段决策链路。
              </p>
            </div>
          ) : (
            <>
              <ClusterJobSummary job={selectedJob} />

              {!profileReady && (
                <div className="cluster-profile-cta" role="status">
                  <div className="cluster-profile-copy">
                    <strong>先完善简历档案，才能生成有依据的评分</strong>
                    <p>
                      五阶段链路会保留但停在门禁；档案保存后回到本页，即可按真实引擎逐段执行并签批。
                    </p>
                  </div>
                  <button type="button" className="cluster-btn cluster-btn-primary" onClick={goToResume}>
                    去完善简历档案
                  </button>
                </div>
              )}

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
                    profileReady={profileReady}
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
                            profileReady={profileReady}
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

      <p className="decision-footnote">
        数据口径：岗位字段来自 27届网申汇总表快照；评分与证据仅在已保存档案时由确定性规则层生成，不返回无档案分数。
      </p>
    </section>
  );
}

export default ClusterWorkbench;
