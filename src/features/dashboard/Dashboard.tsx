import { useCallback, useEffect, useState } from 'react';
import type { DashboardOverview } from '@/types';
import { fetchDashboardOverview } from '@/lib/api';
import { FunnelPanel } from './FunnelPanel';
import { ScoreDistributionPanel } from './ScoreDistributionPanel';
import { CapabilityGapPanel } from './CapabilityGapPanel';
import { TodoPanel } from './TodoPanel';

interface DashboardProps {
  /** S10：待办空状态 CTA 跳转投递看板，可选，不传不影响既有只读逻辑 */
  onGoApplications?: () => void;
}

export function Dashboard({ onGoApplications }: DashboardProps) {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchDashboardOverview();
      setOverview(body.item);
    } catch (err: unknown) {
      setOverview(null);
      setError(err instanceof Error ? err.message : '求职全景仪表盘加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="dashboard">
      <div className="dashboard-head">
        <h2>求职全景仪表盘</h2>
        <p>
          只读聚合投递看板与评分引擎的关键信息：投递漏斗、分数与档位分布、能力缺口、待办清单一屏总览。
          全部演示数据均为虚构，本面板不做任何写入。
        </p>
      </div>

      {loading && (
        <div className="cluster-panel-placeholder drawer-status" role="status">
          正在聚合求职全景数据…
        </div>
      )}

      {!loading && error && (
        <div className="dashboard-error-block" role="alert">
          <div className="drawer-status drawer-status-error">{error}</div>
          <button type="button" className="cluster-btn cluster-btn-secondary dashboard-retry-btn" onClick={() => void load()}>
            重新加载
          </button>
        </div>
      )}

      {!loading && !error && overview && (
        <div className="dashboard-body">
          {overview.overallDegraded && (
            <div className="degraded-banner" role="status">
              离线分析快照：语义层未连通，当前仪表盘由确定性规则与预置证据聚合生成，数字口径仍可完整追溯。
            </div>
          )}
          <FunnelPanel funnel={overview.funnel} />
          <ScoreDistributionPanel distribution={overview.scoreDistribution} />
          <CapabilityGapPanel gaps={overview.capabilityGaps} />
          <TodoPanel todos={overview.todos} onGoApplications={onGoApplications} />
        </div>
      )}
    </section>
  );
}

export default Dashboard;
