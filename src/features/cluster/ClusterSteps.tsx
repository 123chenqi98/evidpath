import type { ClusterBlueprint } from '@/types';
import type { ClusterState } from './clusterReducer';
import { STAGE_STATUS_LABEL } from './clusterReducer';

interface ClusterStepsProps {
  blueprint: ClusterBlueprint | null;
  state: ClusterState;
}

export function ClusterSteps({ blueprint, state }: ClusterStepsProps) {
  return (
    <ol className="cluster-steps" aria-label="集群阶段步骤条">
      {(blueprint?.stages ?? []).map((stage) => {
        const node = state.stages[stage.stageKey];
        const isActive = state.activeStageKey === stage.stageKey && node.status !== 'done';
        return (
          <li
            key={stage.stageKey}
            className={`cluster-step cluster-step-${node.status}${isActive ? ' cluster-step-active' : ''}`}
            aria-current={isActive ? 'step' : undefined}
          >
            <span className="cluster-step-dot" aria-hidden="true">
              {stage.order}
            </span>
            <div className="cluster-step-copy">
              <p className="cluster-step-role">{stage.role}</p>
              <p className="cluster-step-status">{STAGE_STATUS_LABEL[node.status]}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
