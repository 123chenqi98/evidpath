// S19 折叠复盘区包装组件：静态拼装三个既有只读面板，供 ApplicationBoard 经 React.lazy 独立分包。
// 纪律：不传任何新 props、不改面板内部；漏斗/分数/缺口三个面板保持原文件原样复用。
import type { DashboardOverview } from '@/types';
import { FunnelPanel } from '../dashboard/FunnelPanel';
import { ScoreDistributionPanel } from '../dashboard/ScoreDistributionPanel';
import { CapabilityGapPanel } from '../dashboard/CapabilityGapPanel';

interface ReviewFoldProps {
  overview: DashboardOverview;
}

export function ReviewFold({ overview }: ReviewFoldProps) {
  return (
    <div className="track-review-body">
      <FunnelPanel funnel={overview.funnel} />
      <ScoreDistributionPanel distribution={overview.scoreDistribution} />
      <CapabilityGapPanel gaps={overview.capabilityGaps} />
    </div>
  );
}

export default ReviewFold;
