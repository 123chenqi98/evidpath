import { useState } from 'react';
import {
  DIMENSION_META,
  MATCH_DIMENSION_LABEL,
  type DimensionScore,
  type MatchResponse,
} from '@/types';
import { fetchMatch } from '@/lib/api';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';

interface MatchAnalysisProps {
  jobId: string;
}

const VERDICT_CLASS: Record<DimensionScore['verdict'], string> = {
  满足: 'verdict-pass',
  部分满足: 'verdict-partial',
  缺失: 'verdict-miss',
  硬伤: 'verdict-fail',
};

export function MatchAnalysis({ jobId }: MatchAnalysisProps) {
  const [data, setData] = useState<MatchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  async function loadMatch() {
    setLoading(true);
    setError(null);
    try {
      const match = await fetchMatch(jobId);
      setData(match);
      // S10 引导埋点 s2：评分证据加载成功即打勾，不改变匹配数据流
      markOnboardingStep('s2_evidence');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '匹配分析失败');
    } finally {
      setLoading(false);
    }
  }

  function toggle(dimension: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dimension)) next.delete(dimension);
      else next.add(dimension);
      return next;
    });
  }

  if (!data && !loading) {
    return (
      <section className="match-analysis">
        <button type="button" className="filter-reset match-load-btn" onClick={loadMatch}>
          生成匹配分析（规则层 + 语义层）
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
      <section className="match-analysis">
        <div className="drawer-status">正在运行混合评分引擎，请稍候…</div>
      </section>
    );
  }

  if (!data) return null;
  const { item, degraded, degradeReason } = data;

  return (
    <section className="match-analysis">
      {degraded && (
        <div className="degraded-banner" role="status" data-degrade-code={degradeReason ?? undefined}>
          当前为离线快照：未接入外部模型，结论由确定性规则与预置证据生成
        </div>
      )}

      <div className="match-summary">
        <div className="match-total">
          <span className="match-total-num">{item.totalScore}</span>
          <span className="match-total-label">综合评分 / 100</span>
        </div>
        <div className="match-summary-meta">
          <span className={`decision-badge decision-${item.decision}`}>{item.decision}</span>
          <div className="risk-tag-row">
            {item.riskTags.length > 0 ? (
              item.riskTags.map((tag) => (
                <span key={tag} className="risk-tag">
                  {tag}
                </span>
              ))
            ) : (
              <span className="risk-tag risk-tag-none">未命中风险线索</span>
            )}
          </div>
        </div>
      </div>

      <p className="match-summary-text">{item.summary}</p>

      <div className="dimension-bars">
        {item.dimensions.map((d) => (
          <div key={d.dimension} className="dimension-bar-row">
            <span className="dimension-bar-label">
              {MATCH_DIMENSION_LABEL[d.dimension]}
              <em className="dimension-weight">权重 {Math.round(d.weight * 100)}%</em>
            </span>
            <span className="dimension-bar-track">
              <span className="dimension-bar-fill" style={{ width: `${d.score}%` }} />
            </span>
            <span className="dimension-bar-score">{d.score}</span>
          </div>
        ))}
      </div>

      <h4 className="parsed-subhead">五维证据卡（点击展开双向原文引用与口径）</h4>
      <div className="evidence-cards">
        {item.dimensions.map((d) => {
          const open = expanded.has(d.dimension);
          return (
            <article key={d.dimension} className="evidence-card">
              <button
                type="button"
                className="evidence-card-head"
                aria-expanded={open}
                // 阻止鼠标点击产生焦点滚动，保证展开/收起内部滚动位零跳动（键盘 Tab 焦点不受影响）
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggle(d.dimension)}
              >
                <span className="evidence-card-title">
                  {MATCH_DIMENSION_LABEL[d.dimension]}
                  <em className="evidence-layer">{DIMENSION_META[d.dimension].layer}</em>
                </span>
                <span className="evidence-card-right">
                  <span className={`verdict-pill ${VERDICT_CLASS[d.verdict]}`}>{d.verdict}</span>
                  <span className="evidence-score">{d.score}</span>
                  <span className={`evidence-caret ${open ? 'evidence-caret-open' : ''}`} aria-hidden="true">
                    ⌄
                  </span>
                </span>
              </button>

              {open && (
                <div className="evidence-card-body">
                  <p className="evidence-rationale">{d.rationale}</p>
                  <div className="quote-grid">
                    <div className="quote-block">
                      <h5>JD 原文引用</h5>
                      <p className="quote-text">「{d.jdQuote}」</p>
                    </div>
                    <div className="quote-block">
                      <h5>简历事实引用</h5>
                      <p className="quote-text">「{d.candidateQuote}」</p>
                    </div>
                  </div>
                  {d.deductions.length > 0 && (
                    <div className="deduction-block">
                      <h5>扣分项</h5>
                      <ul className="deduction-list">
                        {d.deductions.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {d.synonymSuggestions && d.synonymSuggestions.length > 0 && (
                    <div className="deduction-block">
                      <h5>近义技能映射建议（LLM）</h5>
                      <p className="quote-text">{d.synonymSuggestions.join('、')}</p>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      <details className="weight-disclosure">
        <summary onMouseDown={(e) => e.preventDefault()}>评分权重与口径公示</summary>
        <ul className="weight-list">
          {item.dimensions.map((d) => (
            <li key={d.dimension}>
              <b>{MATCH_DIMENSION_LABEL[d.dimension]}</b>（{Math.round(d.weight * 100)}% ·{' '}
              {DIMENSION_META[d.dimension].layer}）：{DIMENSION_META[d.dimension].rationale}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
