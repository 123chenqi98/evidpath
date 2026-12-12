import type { ClusterBlueprint, ClusterStageKey } from '@/types';
import type { ClusterState } from './clusterReducer';
import { countApprovedStages, countFinishedStages, isOverallDegraded } from './clusterReducer';

interface ClusterRunBarProps {
  blueprint: ClusterBlueprint | null;
  state: ClusterState;
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} 秒`;
}

export function ClusterRunBar({ blueprint, state }: ClusterRunBarProps) {
  const activeMeta = blueprint?.stages.find((item) => item.stageKey === state.activeStageKey) ?? null;
  const activeNode = state.stages[state.activeStageKey as ClusterStageKey];
  const finishedCount = countFinishedStages(state);
  const approvedCount = countApprovedStages(state);
  const degraded = isOverallDegraded(state);
  const durationText = activeNode.status === 'running' ? '计时中…' : formatDuration(activeNode.durationMs);

  return (
    <section className="cluster-runbar" aria-live="polite">
      <div className="cluster-runbar-main">
        <span className="cluster-runbar-label">当前角色</span>
        <strong className="cluster-runbar-role">{activeMeta ? activeMeta.role : '待启动'}</strong>
        <span className="cluster-runbar-stage">
          {activeMeta ? `第 ${activeMeta.order} / 5 阶段 · ${activeMeta.stageKey}` : ''}
        </span>
      </div>
      <div className="cluster-runbar-meta">
        <span className="cluster-runbar-progress">
          已批准 <b>{approvedCount}</b> / 5 · 已执行 {finishedCount} / 5
        </span>
        {degraded && (
          <span className="cluster-degraded-badge" role="status">
            离线快照 · 规则生成
          </span>
        )}
        <span className="cluster-runbar-duration">本阶段耗时：{durationText}</span>
      </div>
    </section>
  );
}
