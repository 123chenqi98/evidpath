import type { DashboardScoreDistribution } from '@/types';

interface ScoreDistributionPanelProps {
  distribution: DashboardScoreDistribution;
}

const BUCKET_LABEL_BY_KEY: Record<string, string> = {
  high: '高分段',
  mid: '中分段',
  low: '低分段',
};

export function ScoreDistributionPanel({ distribution }: ScoreDistributionPanelProps) {
  return (
    <section className="dashboard-panel" aria-labelledby="dashboard-score-title">
      <div className="dashboard-panel-head">
        <div>
          <h3 id="dashboard-score-title" className="dashboard-panel-title">
            分数与档位分布
          </h3>
          <p className="dashboard-panel-source">
            数据来源：评分引擎 getMatch 五岗 MatchResult（已聚合 {distribution.matchedJobCount} 岗，缺失{' '}
            {distribution.missingJobIds.length} 岗）
          </p>
        </div>
      </div>

      <h4 className="parsed-subhead">岗位总分与决策档位（窄屏可在表内横向滑动）</h4>
      <div className="dashboard-table-wrap">
        <table className="compare-table dashboard-table">
          <thead>
            <tr>
              <th scope="col" className="compare-table-index">
                岗位
              </th>
              <th scope="col">岗位 ID</th>
              <th scope="col">总分</th>
              <th scope="col" className="dashboard-th-bucket">
                分桶
              </th>
              <th scope="col">决策档位</th>
            </tr>
          </thead>
          <tbody>
            {distribution.jobScores.map((row) => (
              <tr key={row.jobId}>
                <th scope="row">{row.available ? row.title : `${row.title ?? row.jobId}（评分缺失）`}</th>
                <td className="compare-cell-score dashboard-cell-token">{row.jobId}</td>
                <td className="compare-cell-score">
                  {row.available ? <b>{row.totalScore}</b> : <span className="compare-cell-empty">—</span>}
                </td>
                <td className="compare-cell-score">
                  {row.available && row.bucket ? (
                    <span className="verdict-pill verdict-partial">{BUCKET_LABEL_BY_KEY[row.bucket] ?? row.bucket}</span>
                  ) : (
                    <span className="compare-cell-empty">—</span>
                  )}
                </td>
                <td>
                  {row.available && row.decision ? (
                    <span className={`decision-badge decision-${row.decision}`}>{row.decision}</span>
                  ) : (
                    <span className="compare-cell-empty">暂无评分</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="dashboard-sub-grid">
        <div>
          <h4 className="parsed-subhead">总分分桶计数</h4>
          <div className="dashboard-table-wrap">
            <table className="compare-table dashboard-table">
              <thead>
                <tr>
                  <th scope="col">分桶</th>
                  <th scope="col">区间</th>
                  <th scope="col">岗位数</th>
                </tr>
              </thead>
              <tbody>
                {distribution.bucketCounts.map((bucket) => (
                  <tr key={bucket.key}>
                    <th scope="row">{BUCKET_LABEL_BY_KEY[bucket.key] ?? bucket.key}</th>
                    <td className="compare-cell-score">{bucket.label}</td>
                    <td className="compare-cell-score">{bucket.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h4 className="parsed-subhead">决策档位计数（按实际出现档位聚合）</h4>
          <div className="dashboard-table-wrap">
            <table className="compare-table dashboard-table">
              <thead>
                <tr>
                  <th scope="col">决策档位</th>
                  <th scope="col">岗位数</th>
                </tr>
              </thead>
              <tbody>
                {distribution.decisionCounts.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="compare-cell-empty">
                      暂无可统计的评分结果
                    </td>
                  </tr>
                ) : (
                  distribution.decisionCounts.map((item) => (
                    <tr key={item.decision}>
                      <th scope="row">
                        <span className={`decision-badge decision-${item.decision}`}>{item.decision}</span>
                      </th>
                      <td className="compare-cell-score">{item.count}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ScoreDistributionPanel;
