import type {
  ClusterBlueprintStage,
  ClusterEvidenceRef,
  ClusterScreenOutput,
  ClusterStageResult,
  ClusterTrackOutput,
  InterviewPrep,
  MatchResult,
  TargetedResumePlan,
} from '@/types';
import type { StageNode } from './clusterReducer';
import { STAGE_STATUS_LABEL, formatReviewTime } from './clusterReducer';

interface ClusterAgentCardProps {
  stage: ClusterBlueprintStage;
  node: StageNode;
  evidenceOpen: boolean;
  /** S50 快速模式开关：开启时在阶段卡上明示「自动签批」，避免用户误以为门禁被绕过 */
  autoApprove?: boolean;
  onToggleEvidence: () => void;
}

/** 各阶段最近一条结论：只读取引擎产出字段，不新增事实 */
function buildConclusion(result: ClusterStageResult | null): string {
  if (!result) return '尚未执行，等待门禁启动';
  if (result.status === 'failed') {
    return result.error?.message ?? '阶段引擎执行失败，可重试本阶段';
  }
  switch (result.stageKey) {
    case 'screen': {
      const output = result.output as ClusterScreenOutput;
      const failedGates = output.checks.filter((item) => !item.pass).map((item) => item.label);
      return output.allPassed
        ? '硬门槛三项（学历 / 届别 / 城市）全部通过'
        : `硬门槛未通过项：${failedGates.join('、')}`;
    }
    case 'diagnose': {
      const output = result.output as MatchResult;
      return `综合评分 ${output.totalScore} / 100，决策档位「${output.decision}」，风险标签 ${
        output.riskTags.length > 0 ? output.riskTags.join('、') : '无'
      }`;
    }
    case 'plan': {
      const output = result.output as TargetedResumePlan;
      const actionCount = output.steps.reduce((sum, step) => sum + step.items.length, 0);
      return `四步定向方案已生成，共 ${actionCount} 条证据驱动动作`;
    }
    case 'interview': {
      const output = result.output as InterviewPrep;
      const questionCount = output.groups.reduce((sum, group) => sum + group.questions.length, 0);
      return `文字版题单已生成，共 ${output.groups.length} 组 ${questionCount} 题`;
    }
    case 'track': {
      const output = result.output as ClusterTrackOutput;
      return output.recommendation.suggestJoin
        ? `建议加入投递看板，初始态「${output.recommendation.suggestedStatus}」`
        : '决策档位为「不建议」，不建议加入投递看板';
    }
    default:
      return '';
  }
}

function EvidenceRefList({ refs }: { refs: ClusterEvidenceRef[] }) {
  if (refs.length === 0) {
    return <p className="cluster-evidence-empty">本阶段暂无证据引用。</p>;
  }
  return (
    <div className="cluster-evidence-list">
      {refs.map((ref) => (
        <div key={ref.refKey} className="cluster-evidence-ref">
          <p className="cluster-evidence-head">
            {ref.label ? `${ref.label} · ` : ''}
            <code>{ref.locator}</code>
          </p>
          {typeof ref.jdQuote === 'string' && (
            <div className="quote-block">
              <h5>JD 原文引用</h5>
              <p className="quote-text">「{ref.jdQuote}」</p>
            </div>
          )}
          {typeof ref.candidateQuote === 'string' && (
            <div className="quote-block">
              <h5>简历事实引用</h5>
              <p className="quote-text">「{ref.candidateQuote}」</p>
            </div>
          )}
          {typeof ref.quote === 'string' && (
            <div className="quote-block">
              <h5>原文引用</h5>
              <p className="quote-text">「{ref.quote}」</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function ClusterAgentCard({
  stage,
  node,
  evidenceOpen,
  autoApprove = false,
  onToggleEvidence,
}: ClusterAgentCardProps) {
  const hasEvidence = (node.result?.evidenceRefs.length ?? 0) > 0;
  const degraded = node.result?.degraded === true;

  return (
    <article className="cluster-agent-card">
      <header className="cluster-agent-head">
        <div className="cluster-agent-id">
          <span className="cluster-agent-order">第 {stage.order} 阶段</span>
          <h3 className="cluster-agent-role">{stage.role}</h3>
        </div>
        <div className="cluster-agent-flags">
          {autoApprove && <span className="cluster-auto-badge">自动签批</span>}
          <span className={`cluster-status-pill cluster-status-${node.status}`}>
            {STAGE_STATUS_LABEL[node.status]}
          </span>
        </div>
      </header>

      <p className="cluster-agent-duty">{stage.responsibility}</p>
      {degraded && (
        <p
          className="cluster-agent-degraded"
          role="status"
          data-degrade-code={node.result?.degradeReason ?? undefined}
        >
          当前为离线快照：未接入外部模型，本阶段结论由确定性规则生成
        </p>
      )}
      <p className="cluster-agent-conclusion">{buildConclusion(node.result)}</p>
      {node.status === 'failed' && node.message && (
        <p className="cluster-agent-error" role="alert">
          {node.message}
        </p>
      )}
      {node.status === 'rejected' && (
        <p className="cluster-agent-rejected" role="status">
          本阶段结论已被驳回，请重跑后再次提交门禁签批
        </p>
      )}

      {node.reviews.length > 0 && (
        <div className="cluster-review-timeline" aria-label="审阅轨迹">
          <h4 className="cluster-review-title">审阅轨迹</h4>
          <ol className="cluster-review-list">
            {node.reviews.map((review, index) => (
              <li
                key={`${review.at}-${index}`}
                className={`cluster-review-item cluster-review-${review.decision}`}
              >
                <span className="cluster-review-decision">
                  {review.decision === 'approved' ? '已批准' : '已驳回'}
                </span>
                {review.decision === 'rejected' && review.reason && (
                  <span className="cluster-review-reason">{review.reason}</span>
                )}
                <time className="cluster-review-time" dateTime={new Date(review.at).toISOString()}>
                  {formatReviewTime(review.at)}
                </time>
              </li>
            ))}
          </ol>
        </div>
      )}

      <button
        type="button"
        className="cluster-evidence-toggle"
        aria-expanded={evidenceOpen}
        disabled={!hasEvidence}
        // 与证据卡一致：阻止鼠标焦点滚动，展开/收起保持页面滚动位零跳动
        onMouseDown={(event) => event.preventDefault()}
        onClick={onToggleEvidence}
      >
        {evidenceOpen ? '收起原文证据' : `展开原文证据（${node.result?.evidenceRefs.length ?? 0}）`}
        <span className={`evidence-caret ${evidenceOpen ? 'evidence-caret-open' : ''}`} aria-hidden="true">
          ⌄
        </span>
      </button>

      {evidenceOpen && hasEvidence && node.result && (
        <div className="cluster-agent-body">
          <EvidenceRefList refs={node.result.evidenceRefs} />
        </div>
      )}
    </article>
  );
}
