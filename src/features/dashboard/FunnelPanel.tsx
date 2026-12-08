import type { DashboardFunnel } from '@/types';

interface FunnelPanelProps {
  funnel: DashboardFunnel;
}

const TERMINAL_STATUSES = new Set(['Offer', '已拒绝', '已关闭']);

/** 百分比文字：总量为 0 时无口径可言，展示占位符；只做文字比例，不引入图形图表 */
function formatPercent(part: number, total: number): string {
  if (total <= 0) return '—';
  return `${Math.round((part / total) * 100)}%`;
}

function formatRate(rate: number | null, denominatorZero: boolean): string {
  if (denominatorZero || rate === null) return '—（分母为 0）';
  return `${Math.round(rate * 100)}%`;
}

export function FunnelPanel({ funnel }: FunnelPanelProps) {
  const terminalCount = funnel.stages
    .filter((stage) => TERMINAL_STATUSES.has(stage.status))
    .reduce((sum, stage) => sum + stage.count, 0);
  const activeCount = funnel.total - terminalCount;

  return (
    <section className="dashboard-panel" aria-labelledby="dashboard-funnel-title">
      <div className="dashboard-panel-head">
        <div>
          <h3 id="dashboard-funnel-title" className="dashboard-panel-title">
            投递漏斗
          </h3>
          <p className="dashboard-panel-source">数据来源：投递看板（内存 store 实时聚合，只读）</p>
        </div>
      </div>

      <div className="dashboard-stat-grid">
        <div className="dashboard-stat-card">
          <span className="dashboard-stat-num">{funnel.total}</span>
          <span className="dashboard-stat-label">投递总量</span>
        </div>
        <div className="dashboard-stat-card">
          <span className="dashboard-stat-num">{activeCount}</span>
          <span className="dashboard-stat-label">进行中</span>
        </div>
        <div className="dashboard-stat-card">
          <span className="dashboard-stat-num">{terminalCount}</span>
          <span className="dashboard-stat-label">已终态</span>
        </div>
      </div>

      <h4 className="parsed-subhead">七态分布（状态 · 条数 · 占比）</h4>
      <div className="dashboard-table-wrap">
        <table className="compare-table dashboard-table">
          <thead>
            <tr>
              <th scope="col" className="compare-table-index">
                投递状态
              </th>
              <th scope="col">条数</th>
              <th scope="col">占总量比例</th>
            </tr>
          </thead>
          <tbody>
            {funnel.stages.map((stage) => (
              <tr key={stage.status}>
                <th scope="row">{stage.status}</th>
                <td className="compare-cell-score">{stage.count}</td>
                <td className="compare-cell-score">{formatPercent(stage.count, funnel.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4 className="parsed-subhead">主链相邻阶段转化率（待投递 → 已投递 → 笔试 → 面试中 → Offer）</h4>
      <div className="dashboard-table-wrap">
        <table className="compare-table dashboard-table">
          <thead>
            <tr>
              <th scope="col" className="compare-table-index">
                转化环节
              </th>
              <th scope="col">上游条数</th>
              <th scope="col">下游条数</th>
              <th scope="col">转化率</th>
            </tr>
          </thead>
          <tbody>
            {funnel.conversions.map((conversion) => (
              <tr key={`${conversion.from}-${conversion.to}`}>
                <th scope="row">
                  {conversion.from} → {conversion.to}
                </th>
                <td className="compare-cell-score">{conversion.fromCount}</td>
                <td className="compare-cell-score">{conversion.toCount}</td>
                <td className="compare-cell-score">{formatRate(conversion.rate, conversion.denominatorZero)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default FunnelPanel;
