import { useEffect, useReducer, useRef, useState } from 'react';
import { jobs } from '@/data/seed';
import type { ClusterBlueprint, ClusterStageKey } from '@/types';
import { fetchClusterBlueprint, runClusterStage } from '@/lib/api';
import {
  clusterReducer,
  createInitialState,
  nextStageKey,
} from './clusterReducer';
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
  const [state, dispatch] = useReducer(clusterReducer, jobs[0]?.id ?? '', createInitialState);
  const [blueprint, setBlueprint] = useState<ClusterBlueprint | null>(null);
  const [blueprintLoading, setBlueprintLoading] = useState(true);
  const [blueprintError, setBlueprintError] = useState<string | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const inflightRef = useRef(false);

  // 岗位抽屉入口：收到信号后切换岗位并重置整条流水线
  useEffect(() => {
    if (launchSignal) {
      setEvidenceOpen(false);
      dispatch({ type: 'select_job', jobId: launchSignal.jobId });
    }
    // 仅在信号时间戳变化时响应，避免普通重渲染重复重置
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchSignal?.at]);

  // 蓝图随岗位拉取：阶段定义唯一事实来源在后端
  useEffect(() => {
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
  }, [state.jobId]);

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

  function handleApprove() {
    const current = state.activeStageKey;
    dispatch({ type: 'approve', stageKey: current });
    const next = nextStageKey(current);
    if (next) {
      void executeStage(next);
    }
  }

  function handleJobChange(event: React.ChangeEvent<HTMLSelectElement>) {
    setEvidenceOpen(false);
    dispatch({ type: 'select_job', jobId: event.target.value });
  }

  const activeStageKey = state.activeStageKey;
  const activeMeta = blueprint?.stages.find((item) => item.stageKey === activeStageKey) ?? null;
  const activeNode = state.stages[activeStageKey];
  const isLast = nextStageKey(activeStageKey) === null;
  const hasEvidence = (activeNode.result?.evidenceRefs.length ?? 0) > 0;
  const selectedJob = jobs.find((job) => job.id === state.jobId);

  return (
    <section className="cluster-workbench">
      <div className="cluster-head">
        <h2>求职决策 Agent 集群</h2>
        <p>主决策官按序调度五个子角色，每个阶段停在门禁，人工签批后才推进；全程证据可回溯。</p>
      </div>

      <div className="cluster-job-selector">
        <label htmlFor="cluster-job-select">选择岗位</label>
        <select
          id="cluster-job-select"
          className="filter-select"
          value={state.jobId}
          onChange={handleJobChange}
        >
          {jobs.map((job) => (
            <option key={job.id} value={job.id}>
              {job.title} · {job.company}（{job.id}）
            </option>
          ))}
        </select>
        {selectedJob && (
          <span className="cluster-job-meta">
            {selectedJob.city} · {selectedJob.educationRequired} · {selectedJob.cohortRequired}
          </span>
        )}
      </div>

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
          <ClusterRunBar blueprint={blueprint} state={state} />

          <div className="cluster-layout">
            <ClusterSteps blueprint={blueprint} state={state} />

            <div className="cluster-main">
              {activeMeta && (
                <>
                  <ClusterAgentCard
                    stage={activeMeta}
                    node={activeNode}
                    evidenceOpen={evidenceOpen}
                    onToggleEvidence={() => setEvidenceOpen((prev) => !prev)}
                  />
                  <ClusterGate
                    node={activeNode}
                    isLast={isLast}
                    hasEvidence={hasEvidence}
                    evidenceOpen={evidenceOpen}
                    onApprove={handleApprove}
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
    </section>
  );
}

export default ClusterWorkbench;
