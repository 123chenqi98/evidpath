import { useId, useState } from 'react';
import type { StageNode } from './clusterReducer';

interface ClusterGateProps {
  node: StageNode;
  isLast: boolean;
  hasEvidence: boolean;
  evidenceOpen: boolean;
  /** S58 档案就绪：未完善档案时阶段执行与签批全部锁定，绝不产出无依据评分 */
  profileReady: boolean;
  /** S17 驳回理由草稿，由工作台层持有（切换阶段自动清空） */
  rejectReason: string;
  onRejectReasonChange: (value: string) => void;
  onApprove: () => void;
  onReject: () => void;
  onRun: () => void;
  onToggleEvidence: () => void;
}

/**
 * 门禁操作区：阶段停在 blocked 时必须人工「批准并继续」才推进，
 * 任何状态下都不存在自动连跑；min-height 锁定，按钮切换不产生几何跳动。
 * S17：blocked 提供批准 / 驳回 / 重跑三动作；驳回理由卡独立于 gate 之外常占位。
 */
export function ClusterGate({
  node,
  isLast,
  hasEvidence,
  evidenceOpen,
  profileReady,
  rejectReason,
  onRejectReasonChange,
  onApprove,
  onReject,
  onRun,
  onToggleEvidence,
}: ClusterGateProps) {
  const textareaId = useId();
  const [rejectExpanded, setRejectExpanded] = useState(true);
  const reasonValid = rejectReason.trim().length >= 2;
  const showRejectPanel = node.status === 'blocked' || node.status === 'rejected';
  // 无档案：执行/签批/驳回全部锁定，按钮文案与门禁状态不变，仅禁用并给出原因
  const locked = !profileReady;

  return (
    <>
      <div className="cluster-gate" role="group" aria-label="阶段门禁操作">
        {node.status === 'pending' && (
          <button
            type="button"
            className="cluster-btn cluster-btn-primary"
            onClick={onRun}
            disabled={locked}
            title={locked ? '先完善简历档案，再运行阶段' : undefined}
          >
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
            <button
              type="button"
              className="cluster-btn cluster-btn-primary"
              onClick={onApprove}
              disabled={locked}
              title={locked ? '先完善简历档案，再签批阶段结论' : undefined}
            >
              {isLast ? '批准并生成备战包' : '批准并继续'}
            </button>
            <button
              type="button"
              className="cluster-btn cluster-btn-danger"
              onClick={onReject}
              disabled={!reasonValid || locked}
              title={locked ? '先完善简历档案，再签批阶段结论' : undefined}
            >
              驳回重跑
            </button>
            <button
              type="button"
              className="cluster-btn cluster-btn-secondary"
              onClick={onRun}
              disabled={locked}
              title={locked ? '先完善简历档案，再运行阶段' : undefined}
            >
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

        {node.status === 'rejected' && (
          <>
            <button
              type="button"
              className="cluster-btn cluster-btn-primary"
              onClick={onRun}
              disabled={locked}
              title={locked ? '先完善简历档案，再运行阶段' : undefined}
            >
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
            <button
              type="button"
              className="cluster-btn cluster-btn-primary"
              onClick={onRun}
              disabled={locked}
              title={locked ? '先完善简历档案，再运行阶段' : undefined}
            >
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

      {locked && (
        <p className="cluster-gate-locked" role="status">
          档案未完善：阶段执行与签批已暂停，请先保存求职档案。
        </p>
      )}

      {/* 驳回理由独立卡：常占位、固定 min-height，填写/收起只在卡内变化，不推动 gate 与下方布局 */}
      {showRejectPanel && (
        <div className="cluster-reject-panel">
          <div className="cluster-reject-head">
            <label htmlFor={textareaId} className="cluster-reject-label">
              驳回理由（trim 后至少 2 个字符）
            </label>
            <button
              type="button"
              className="cluster-reject-toggle"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setRejectExpanded((prev) => !prev)}
              aria-expanded={rejectExpanded}
            >
              {rejectExpanded ? '收起' : '填写驳回理由'}
            </button>
          </div>

          {rejectExpanded ? (
            <div className="cluster-reject-body">
              <textarea
                id={textareaId}
                className="cluster-reject-textarea"
                value={rejectReason}
                onChange={(event) => onRejectReasonChange(event.target.value)}
                placeholder="请填写驳回理由，重跑后本阶段将再次回到门禁等你签批"
                rows={3}
                maxLength={200}
                disabled={node.status !== 'blocked'}
              />
              <div className="cluster-reject-actions">
                <button
                  type="button"
                  className="cluster-btn cluster-btn-danger"
                  onClick={onReject}
                  onMouseDown={(event) => event.preventDefault()}
                  disabled={!reasonValid || node.status !== 'blocked'}
                >
                  确认驳回并重跑
                </button>
                {node.status === 'rejected' && (
                  <span className="cluster-reject-hint" role="status">
                    本阶段已驳回，请重跑后重新提交签批
                  </span>
                )}
                {node.status === 'blocked' && (
                  <span className="cluster-reject-hint">
                    驳回后本阶段进入「已驳回」，后续阶段将回到待执行
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="cluster-reject-hint">
              如需驳回本阶段结论，展开后填写驳回理由（至少 2 个字符）；不驳回可直接批准或重跑。
            </p>
          )}
        </div>
      )}
    </>
  );
}
