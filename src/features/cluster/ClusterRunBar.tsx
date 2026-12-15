import type { ClusterBlueprint, ClusterStageKey } from '@/types';
import type { ClusterState } from './clusterReducer';
import {
  countApprovedStages,
  countFinishedStages,
  countRemainingStages,
  isOverallDegraded,
} from './clusterReducer';

interface ClusterRunBarProps {
  blueprint: ClusterBlueprint | null;
  state: ClusterState;
  /** S50 快速模式（自动签批）是否开启；false 即默认的逐阶段人工签批 */
  autoApprove: boolean;
  /** S58 档案就绪：无档案时快速模式禁用，绝不空跑出无依据评分 */
  profileReady: boolean;
  /** S50 快速模式状态提示：开启、退回、完成或暂停原因，由工作台层推导 */
  autoNotice: string | null;
  onToggleAuto: () => void;
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} 秒`;
}

export function ClusterRunBar({
  blueprint,
  state,
  autoApprove,
  profileReady,
  autoNotice,
  onToggleAuto,
}: ClusterRunBarProps) {
  const activeMeta = blueprint?.stages.find((item) => item.stageKey === state.activeStageKey) ?? null;
  const activeNode = state.stages[state.activeStageKey as ClusterStageKey];
  const finishedCount = countFinishedStages(state);
  const approvedCount = countApprovedStages(state);
  const remainingCount = countRemainingStages(state);
  const degraded = isOverallDegraded(state);
  const durationText = activeNode.status === 'running' ? '计时中…' : formatDuration(activeNode.durationMs);
  const quickLabel =
    remainingCount === 0 ? '五阶段已全部签批' : `快速跑完（自动签批）· 剩余 ${remainingCount} 阶段`;

  return (
    <>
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

      {/* S50 签批模式条：默认逐阶段人工签批，快速模式只在门禁处自动签批，不减少任何一次真实执行 */}
      <section className="cluster-auto-bar" aria-label="签批模式">
        <div className="cluster-auto-copy">
          <span className={`cluster-auto-tag${autoApprove ? ' cluster-auto-tag-on' : ''}`}>
            {autoApprove ? '自动签批 · 进行中' : '人工逐阶段签批（默认）'}
          </span>
          <p className="cluster-auto-desc">
            快速模式只替你点门禁：每个阶段仍按真实引擎逐段执行并写入审阅轨迹，不会跳过任何一步，随时可退回逐阶段。
          </p>
          {!profileReady && (
            <p className="cluster-auto-notice" role="status">
              档案未完善：快速模式不可开启，阶段执行与签批均已暂停。
            </p>
          )}
          {autoNotice && (
            <p className="cluster-auto-notice" role="status">
              {autoNotice}
            </p>
          )}
        </div>
        <button
          type="button"
          className="cluster-btn cluster-btn-secondary cluster-auto-btn"
          aria-pressed={autoApprove}
          onClick={onToggleAuto}
          disabled={!profileReady || (!autoApprove && remainingCount === 0)}
          title={profileReady ? undefined : '先完善简历档案，再开启快速模式'}
        >
          {autoApprove ? '退回逐阶段签批' : quickLabel}
        </button>
      </section>
    </>
  );
}
