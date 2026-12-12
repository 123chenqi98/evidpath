import { useState } from 'react';
import {
  MATCH_DIMENSION_LABEL,
  type PlanAction,
  type PlanActionType,
  type PlanResponse,
  type PlanSourceField,
} from '@/types';
import { fetchPlan } from '@/lib/api';

interface TargetedPlanProps {
  jobId: string;
}

const TYPE_CHIP_CLASS: Record<PlanActionType, string> = {
  可表达项: 'plan-type-express',
  需补强项: 'plan-type-strengthen',
  风险应对项: 'plan-type-risk',
};

const SOURCE_FIELD_LABEL: Record<PlanSourceField, string> = {
  jdQuote: 'JD 原文引用',
  candidateQuote: '简历事实引用',
  deductions: '扣分项',
};

function ActionCard({ action }: { action: PlanAction }) {
  return (
    <article className="plan-action">
      <div className="plan-action-head">
        <span className={`plan-type-chip ${TYPE_CHIP_CLASS[action.actionType]}`}>{action.actionType}</span>
        <span className="plan-action-meta">
          优先级 #{action.priority} · 失分加权 {action.scoreLoss}
        </span>
      </div>
      <p className="plan-action-suggestion">{action.suggestion}</p>
      <div className="plan-source">
        <h5>
          来源引用 · {SOURCE_FIELD_LABEL[action.sourceField]}（依据：
          {MATCH_DIMENSION_LABEL[action.basisDimension]}，可在上方五维证据卡核验）
        </h5>
        <p className="quote-text">「{action.sourceQuote}」</p>
      </div>
    </article>
  );
}

export function TargetedPlan({ jobId }: TargetedPlanProps) {
  const [data, setData] = useState<PlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadPlan() {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchPlan(jobId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '定向方案生成失败');
    } finally {
      setLoading(false);
    }
  }

  if (!data && !loading) {
    return (
      <section className="targeted-plan">
        <button type="button" className="filter-reset match-load-btn" onClick={loadPlan}>
          生成四步定向简历方案（证据链驱动）
        </button>
        {error && (
          <div className="drawer-status drawer-status-error" role="alert">
            {error}
          </div>
        )}
      </section>
    );
  }

  if (loading) {
    return (
      <section className="targeted-plan">
        <div className="drawer-status">正在生成定向简历方案，请稍候…</div>
      </section>
    );
  }

  if (!data) return null;
  const { item, degraded, degradeReason } = data;

  return (
    <section className="targeted-plan">
      {degraded && (
        <div className="degraded-banner" role="status" data-degrade-code={degradeReason ?? undefined}>
          当前为离线方案快照：未接入外部模型，动作与证据由确定性规则生成，措辞未经模型润色
        </div>
      )}

      <ol className="plan-timeline">
        {item.steps.map((step) => (
          <li key={step.stepKey} className="plan-step">
            <span className="plan-step-dot" aria-hidden="true" />
            <div className="plan-step-body">
              <h4 className="plan-step-title">
                {step.title}
                <em className="plan-step-count">{step.items.length} 条动作</em>
              </h4>
              <div className="plan-action-list">
                {step.items.map((action) => (
                  <ActionCard key={action.actionId} action={action} />
                ))}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
