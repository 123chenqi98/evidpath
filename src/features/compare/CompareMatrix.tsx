import { useState } from 'react';
import { MATCH_DIMENSION_LABEL } from '@/types';
import type { CompareRow, Comparison, DimensionScore, MatchDimension } from '@/types';

interface CompareMatrixProps {
  comparison: Comparison;
}

const VERDICT_CLASS: Record<DimensionScore['verdict'], string> = {
  满足: 'verdict-pass',
  部分满足: 'verdict-partial',
  缺失: 'verdict-miss',
  硬伤: 'verdict-fail',
};

const DIMENSION_ROWS: { key: MatchDimension; label: string }[] = [
  { key: 'd1HardGate', label: 'D1 硬门槛' },
  { key: 'd2Skill', label: 'D2 技能' },
  { key: 'd3Experience', label: 'D3 经历' },
  { key: 'd4Quantitative', label: 'D4 量化' },
  { key: 'd5RiskFit', label: 'D5 风险' },
];

function FailedCell() {
  return <span className="compare-cell-empty">—</span>;
}

export function CompareMatrix({ comparison }: CompareMatrixProps) {
  const rows = comparison.rows;
  // S18 逐岗证据下钻：展开态只活在组件内存，默认全部收起；不新增任何请求
  const [openJobs, setOpenJobs] = useState<ReadonlySet<string>>(() => new Set());

  function toggleEvidence(jobId: string) {
    setOpenJobs((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  }

  return (
    <div className="compare-matrix-block">
      <h3 className="parsed-subhead">对比矩阵（岗位为列、指标为行，窄屏可在表内横向滑动）</h3>
      <div className="compare-table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col" className="compare-table-index">
                指标
              </th>
              {rows.map((row) => {
                const evidenceOpen = openJobs.has(row.jobId);
                const hintCount = row.evidenceHints.length;
                return (
                  <th key={row.jobId} scope="col" className="compare-table-col-head">
                    <span className="compare-table-job">{row.title ?? row.jobId}</span>
                    <span className="compare-table-sub">
                      {row.company ?? '未知公司'} · {row.city ?? '—'}
                    </span>
                    <span className="compare-table-sub compare-table-jobid">{row.jobId}</span>
                    {row.status === 'ok' && (
                      <div className="compare-evidence-drill">
                        {hintCount === 0 ? (
                          <button
                            type="button"
                            className="evidence-card-head compare-evidence-toggle"
                            aria-expanded="false"
                            disabled
                            // 与证据卡同范式：阻止焦点滚动，保证 scrollY 零位移
                            onMouseDown={(e) => e.preventDefault()}
                          >
                            <span className="evidence-card-title">暂无原文证据</span>
                          </button>
                        ) : (
                          <article className="evidence-card">
                            <button
                              type="button"
                              className="evidence-card-head compare-evidence-toggle"
                              aria-expanded={evidenceOpen}
                              // 阻止鼠标点击产生焦点滚动，保证展开/收起页面滚动位零跳动
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => toggleEvidence(row.jobId)}
                            >
                              <span className="evidence-card-title">原文证据（{hintCount}）</span>
                              <span
                                className={`evidence-caret ${evidenceOpen ? 'evidence-caret-open' : ''}`}
                                aria-hidden="true"
                              >
                                ⌄
                              </span>
                            </button>

                            {evidenceOpen && (
                              <div className="evidence-card-body compare-evidence-panel">
                                {row.evidenceHints.map((hint) => (
                                  <div key={hint.dimension} className="compare-evidence-hint">
                                    <h5 className="compare-evidence-title">
                                      {MATCH_DIMENSION_LABEL[hint.dimension]} · {hint.verdict}
                                    </h5>
                                    <div className="quote-block">
                                      <h5>JD 原文引用</h5>
                                      <p className="quote-text">「{hint.jdQuote}」</p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </article>
                        )}
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">总分</th>
              {rows.map((row) => (
                <td key={row.jobId} className="compare-cell-score">
                  {row.status === 'ok' ? <b>{row.totalScore}</b> : <FailedCell />}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">决策档位</th>
              {rows.map((row) => (
                <td key={row.jobId}>
                  {row.status === 'ok' && row.decision ? (
                    <span className={`decision-badge decision-${row.decision}`}>{row.decision}</span>
                  ) : (
                    <span className="verdict-pill verdict-fail">引擎失败</span>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">硬门槛结论</th>
              {rows.map((row) => (
                <td key={row.jobId}>
                  {row.status === 'ok' && row.hardGateVerdict ? (
                    <span className={`verdict-pill ${VERDICT_CLASS[row.hardGateVerdict]}`}>
                      {row.hardGateVerdict}
                    </span>
                  ) : (
                    <FailedCell />
                  )}
                </td>
              ))}
            </tr>
            {DIMENSION_ROWS.map((dimension) => (
              <tr key={dimension.key}>
                <th scope="row">{dimension.label}</th>
                {rows.map((row: CompareRow) => {
                  const score = row.dimensionScores[dimension.key];
                  return (
                    <td key={row.jobId} className="compare-cell-score">
                      {score === null || score === undefined ? <FailedCell /> : score}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row">风险标签</th>
              {rows.map((row) => (
                <td key={row.jobId} className="compare-cell-risk">
                  {row.status === 'failed' ? (
                    <span className="compare-cell-empty">{row.error?.message ?? '引擎失败'}</span>
                  ) : row.riskTags.length > 0 ? (
                    row.riskTags.map((tag) => (
                      <span key={tag} className="risk-tag">
                        {tag}
                      </span>
                    ))
                  ) : (
                    <span className="risk-tag risk-tag-none">未命中风险线索</span>
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
