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
              {rows.map((row) => (
                <th key={row.jobId} scope="col" className="compare-table-col-head">
                  <span className="compare-table-job">{row.title ?? row.jobId}</span>
                  <span className="compare-table-sub">
                    {row.company ?? '未知公司'} · {row.city ?? '—'}
                  </span>
                  <span className="compare-table-sub compare-table-jobid">{row.jobId}</span>
                </th>
              ))}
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
