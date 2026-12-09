import type { ClusterBlueprint, ClusterStageKey } from '@/types';
import type { ClusterState } from './clusterReducer';
import { STAGE_STATUS_LABEL, canFocusStage } from './clusterReducer';

interface ClusterStepsProps {
  blueprint: ClusterBlueprint | null;
  state: ClusterState;
  /** S17 回看导航：只切 activeStageKey，不触发任何请求 */
  onFocusStage: (stageKey: ClusterStageKey) => void;
}

export function ClusterSteps({ blueprint, state, onFocusStage }: ClusterStepsProps) {
  return (
    <ol className="cluster-steps" aria-label="集群阶段步骤条">
      {(blueprint?.stages ?? []).map((stage) => {
        const node = state.stages[stage.stageKey];
        const isActive = state.activeStageKey === stage.stageKey;
        const focusable = canFocusStage(state, stage.stageKey);
        return (
          <li
            key={stage.stageKey}
            className={`cluster-step cluster-step-${node.status}${
              isActive ? ' cluster-step-active' : ''
            }${focusable ? '' : ' cluster-step-disabled'}`}
            aria-current={isActive ? 'step' : undefined}
            aria-disabled={focusable ? undefined : true}
          >
            {focusable ? (
              <button
                type="button"
                className="cluster-step-button"
                // 与证据卡同一做法：阻止鼠标按下的默认焦点滚动，回看只切状态，scrollY 零位移
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onFocusStage(stage.stageKey)}
              >
                <span className="cluster-step-dot" aria-hidden="true">
                  {stage.order}
                </span>
                <div className="cluster-step-copy">
                  <p className="cluster-step-role">{stage.role}</p>
                  <p className="cluster-step-status">{STAGE_STATUS_LABEL[node.status]}</p>
                </div>
              </button>
            ) : (
              <span className="cluster-step-button cluster-step-button-static" aria-disabled="true">
                <span className="cluster-step-dot" aria-hidden="true">
                  {stage.order}
                </span>
                <div className="cluster-step-copy">
                  <p className="cluster-step-role">{stage.role}</p>
                  <p className="cluster-step-status">{STAGE_STATUS_LABEL[node.status]}</p>
                </div>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
