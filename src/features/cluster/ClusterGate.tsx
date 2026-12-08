import type { StageNode } from './clusterReducer';

interface ClusterGateProps {
  node: StageNode;
  isLast: boolean;
  hasEvidence: boolean;
  evidenceOpen: boolean;
  onApprove: () => void;
  onRun: () => void;
  onToggleEvidence: () => void;
}

/**
 * 门禁操作区：阶段停在 blocked 时必须人工「批准并继续」才推进，
 * 任何状态下都不存在自动连跑；min-height 锁定，按钮切换不产生几何跳动。
 */
export function ClusterGate({
  node,
  isLast,
  hasEvidence,
  evidenceOpen,
  onApprove,
  onRun,
  onToggleEvidence,
}: ClusterGateProps) {
  return (
    <div className="cluster-gate" role="group" aria-label="阶段门禁操作">
      {node.status === 'pending' && (
        <button type="button" className="cluster-btn cluster-btn-primary" onClick={onRun}>
          启动本阶段
        </button>
      )}

      {node.status === 'running' && (
        <button type="button" className="cluster-btn cluster-btn-primary" disabled>
          阶段执行中…
        </button>
      )}

      {node.status === 'blocked' && (
        <>
          <button type="button" className="cluster-btn cluster-btn-primary" onClick={onApprove}>
            {isLast ? '批准并生成备战包' : '批准并继续'}
          </button>
          <button type="button" className="cluster-btn cluster-btn-secondary" onClick={onRun}>
            重跑本阶段
          </button>
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary"
            onClick={onToggleEvidence}
            disabled={!hasEvidence}
          >
            {evidenceOpen ? '收起证据' : '展开证据'}
          </button>
        </>
      )}

      {node.status === 'failed' && (
        <>
          <button type="button" className="cluster-btn cluster-btn-primary" onClick={onRun}>
            重试本阶段
          </button>
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary"
            onClick={onToggleEvidence}
            disabled={!hasEvidence}
          >
            {evidenceOpen ? '收起证据' : '展开证据'}
          </button>
        </>
      )}

      {node.status === 'done' && (
        <p className="cluster-gate-done" role="status">
          本阶段已签批，{isLast ? '备战包已生成' : '下一阶段接续推进'}
        </p>
      )}
    </div>
  );
}
