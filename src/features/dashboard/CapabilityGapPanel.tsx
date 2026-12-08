import { useState } from 'react';
import { MATCH_DIMENSION_LABEL, type DashboardCapabilityGap } from '@/types';

interface CapabilityGapPanelProps {
  gaps: DashboardCapabilityGap[];
}

export function CapabilityGapPanel({ gaps }: CapabilityGapPanelProps) {
  // 默认全部收起：展开只在面板内部改变高度，容器 overflow-anchor:none 保证页面 scrollY 不位移
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  function toggle(dimension: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dimension)) next.delete(dimension);
      else next.add(dimension);
      return next;
    });
  }

  return (
    <section className="dashboard-panel" aria-labelledby="dashboard-gap-title">
      <div className="dashboard-panel-head">
        <div>
          <h3 id="dashboard-gap-title" className="dashboard-panel-title">
            能力缺口汇总
          </h3>
          <p className="dashboard-panel-source">
            数据来源：评分引擎五岗 MatchResult 维度分（低于 70 分计入缺口，按出现频次排序，证据均为原文子串）
          </p>
        </div>
      </div>

      {gaps.length === 0 ? (
        <div className="dashboard-empty" role="status">
          五个岗位各维度得分均不低于 70 分，暂未识别到能力缺口。
        </div>
      ) : (
        <div className="dashboard-gap-list">
          <div className="dashboard-table-wrap">
            <table className="compare-table dashboard-table">
              <thead>
                <tr>
                  <th scope="col" className="compare-table-index">
                    缺口维度
                  </th>
                  <th scope="col">出现次数</th>
                  <th scope="col">平均分</th>
                  <th scope="col">涉及岗位</th>
                  <th scope="col">原文证据</th>
                </tr>
              </thead>
              <tbody>
                {gaps.map((gap) => {
                  const open = expanded.has(gap.dimension);
                  return (
                    <tr key={gap.dimension} className="dashboard-gap-row">
                      <th scope="row">{MATCH_DIMENSION_LABEL[gap.dimension] ?? gap.dimension}</th>
                      <td className="compare-cell-score">{gap.occurrenceCount}</td>
                      <td className="compare-cell-score">{gap.avgScore}</td>
                      <td className="dashboard-cell-jobs">
                        {gap.jobs.map((jobId) => (
                          <span key={jobId} className="dashboard-job-tag">
                            {jobId}
                          </span>
                        ))}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="dashboard-evidence-toggle"
                          aria-expanded={open}
                          onClick={() => toggle(gap.dimension)}
                        >
                          {open ? '收起证据' : `查看证据（${gap.evidenceHints.length}）`}
                          <span className={open ? 'evidence-caret evidence-caret-open' : 'evidence-caret'}>▾</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {gaps.map((gap) => {
            if (!expanded.has(gap.dimension)) return null;
            return (
              <div key={`${gap.dimension}-evidence`} className="dashboard-gap-evidence">
                <h4 className="parsed-subhead">
                  {MATCH_DIMENSION_LABEL[gap.dimension] ?? gap.dimension} · 原文证据（最多 3 条）
                </h4>
                <div className="dashboard-evidence-grid">
                  {gap.evidenceHints.map((hint) => (
                    <div key={`${hint.jobId}-${gap.dimension}`} className="quote-block">
                      <h5>{hint.jobId} · JD 原文</h5>
                      <p className="quote-text dashboard-quote">{hint.jdQuote}</p>
                      <h5>简历原文</h5>
                      <p className="quote-text dashboard-quote">{hint.candidateQuote}</p>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default CapabilityGapPanel;
