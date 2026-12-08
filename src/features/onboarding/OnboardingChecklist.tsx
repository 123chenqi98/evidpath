// S10 新手使命清单卡片：四步 teach-by-doing，只能靠各面板真实动作打勾（点下一步不能推进）。
// 重放只重新开启 coachmark 流程；重置进度需二次 confirm。展开/收起只影响侧边栏内部布局。
import { findTabKeyByStep } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import {
  ONBOARDING_STEP_COPY,
  ONBOARDING_STEP_KEYS,
  deriveProgress,
  nextPendingStep,
  resetOnboardingProgress,
  replayOnboarding,
  toggleOnboardingChecklist,
  type OnboardingSnapshot,
} from './onboardingStore';

interface OnboardingChecklistProps {
  snapshot: OnboardingSnapshot;
  onNavigate: (tab: TabKey) => void;
}

export function OnboardingChecklist({ snapshot, onNavigate }: OnboardingChecklistProps) {
  const { state, checklistOpen } = snapshot;
  const progress = deriveProgress(state);
  const currentStep = nextPendingStep(state);

  function handleReset() {
    if (window.confirm('确认清空四步新手引导进度并重新开始？已完成的对勾将全部移除。')) {
      resetOnboardingProgress();
    }
  }

  return (
    <section className="onboarding-card" aria-label="新手引导使命清单">
      <button
        type="button"
        className="onboarding-card-head"
        aria-expanded={checklistOpen}
        onClick={toggleOnboardingChecklist}
      >
        <span>新手引导</span>
        <span className="onboarding-card-progress">
          {progress.done}/{progress.total}
          <span
            className={`onboarding-caret ${checklistOpen ? 'onboarding-caret-open' : ''}`}
            aria-hidden="true"
          >
            ⌄
          </span>
        </span>
      </button>

      {checklistOpen && (
        <div className="onboarding-card-body">
          {progress.allDone ? (
            <div className="onboarding-complete" role="status">
              四步使命已全部完成，你已经走通「准备 → 发现 → 决策 → 追踪」完整求职链路。
            </div>
          ) : (
            <ol className="onboarding-step-list">
              {ONBOARDING_STEP_KEYS.map((stepKey, index) => {
                const done = state.completed[stepKey];
                const isCurrent = stepKey === currentStep;
                const tab = findTabKeyByStep(stepKey);
                return (
                  <li
                    key={stepKey}
                    className={[
                      'onboarding-step',
                      done ? 'onboarding-step-done' : '',
                      isCurrent ? 'onboarding-step-current' : '',
                    ]
                      .join(' ')
                      .trim()}
                  >
                    <span className="onboarding-step-mark" aria-hidden="true">
                      {done ? '✓' : index + 1}
                    </span>
                    <span className="onboarding-step-copy">
                      <button
                        type="button"
                        className="onboarding-step-go"
                        disabled={tab === null}
                        onClick={() => tab && onNavigate(tab)}
                      >
                        {ONBOARDING_STEP_COPY[stepKey].mission}
                      </button>
                      <span className="onboarding-step-status">
                        {done ? '已完成' : isCurrent ? '待完成 · 当前步骤' : '待完成'}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="onboarding-card-actions">
            <button type="button" className="onboarding-replay-btn" onClick={replayOnboarding}>
              重放引导
            </button>
            <button type="button" className="onboarding-reset-btn" onClick={handleReset}>
              重置进度
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
