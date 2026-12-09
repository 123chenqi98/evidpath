import { useState } from 'react';
import { MATCH_DIMENSION_LABEL, type Comparison, type DimensionScore } from '@/types';

interface RecommendationCardProps {
  comparison: Comparison;
}

const VERDICT_CLASS: Record<DimensionScore['verdict'], string> = {
  满足: 'verdict-pass',
  部分满足: 'verdict-partial',
  缺失: 'verdict-miss',
  硬伤: 'verdict-fail',
};

export function RecommendationCard({ comparison }: RecommendationCardProps) {
  const { ranking, recommendation } = comparison;
  const [evidenceOpen, setEvidenceOpen] = useState(false);

  if (!recommendation) return null;

  function toggleEvidence() {
    setEvidenceOpen((prev) => !prev);
  }

  return (
    <div className="compare-reco-block">
      <h3 className="parsed-subhead">结论优先 · 推荐排序（确定性规则，每条结论挂接原文证据）</h3>
      <ol className="compare-rank-list">
        {ranking.map((item) => (
          <li
            key={item.jobId}
            className={
              item.jobId === recommendation.topJobId
                ? 'compare-rank-item compare-rank-item-top'
                : 'compare-rank-item'
            }
          >
            <span className="compare-rank-num">{item.rank}</span>
            <div className="compare-rank-body">
              <div className="compare-rank-head">
                <b>{item.title}</b>
                <span className="compare-rank-meta">
                  {item.company} · {item.city} · {item.jobId}
                </span>
              </div>
              <div className="compare-rank-tags">
                <span className={`decision-badge decision-${item.decision}`}>{item.decision}</span>
                <span className="compare-rank-score">总分 {item.totalScore}</span>
                <span className={`verdict-pill ${VERDICT_CLASS[item.hardGateVerdict]}`}>
                  硬门槛 {item.hardGateVerdict}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <article className="evidence-card compare-reco-card">
        <button
          type="button"
          className="evidence-card-head"
          aria-expanded={evidenceOpen}
          // 阻止鼠标点击产生焦点滚动，保证展开/收起页面滚动位零跳动
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleEvidence}
        >
          <span className="evidence-card-title">
            首选推荐理由与原文证据（{recommendation.topJobId}）
            <em className="evidence-layer">规则排序</em>
          </span>
          <span className={`evidence-caret ${evidenceOpen ? 'evidence-caret-open' : ''}`} aria-hidden="true">
            ⌄
          </span>
        </button>

        {evidenceOpen && (
          <div className="evidence-card-body">
            <p className="evidence-rationale">{recommendation.reason}</p>
            {recommendation.evidence.map((evidence) => (
              <div key={evidence.dimension} className="compare-evidence-item">
                <h5 className="compare-evidence-title">
                  {MATCH_DIMENSION_LABEL[evidence.dimension]} · 双向原文引用
                </h5>
                <div className="quote-grid">
                  <div className="quote-block">
                    <h5>JD 原文引用</h5>
                    <p className="quote-text">「{evidence.jdQuote}」</p>
                  </div>
                  <div className="quote-block">
                    <h5>简历事实引用</h5>
                    <p className="quote-text">「{evidence.candidateQuote}」</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </article>
    </div>
  );
}
