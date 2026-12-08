// S10 分组侧边栏：桌面端为左侧 224px  sticky 分组导航，≤960px 由 CSS 切换为顶部横向可滚动芯片条。
// 同一套 DOM 两种形态，不做汉堡菜单、不弹弹窗；coachmark 绝对定位锚定当前使命项，不占文档流。
import { NAV_GROUPS } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import { Coachmark } from '@/features/onboarding/Coachmark';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import {
  ONBOARDING_STEP_KEYS,
  dismissOnboardingCoachmark,
  nextPendingStep,
  type OnboardingSnapshot,
} from '@/features/onboarding/onboardingStore';

interface SidebarProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  snapshot: OnboardingSnapshot;
}

export function Sidebar({ activeTab, onSelect, snapshot }: SidebarProps) {
  // 正常流程锚定第一个未完成步骤；全部完成后重放时回退到首步重新提示
  const pendingStep = nextPendingStep(snapshot.state);
  const currentStep = snapshot.active ? (pendingStep ?? ONBOARDING_STEP_KEYS[0]) : null;

  return (
    <nav className="app-sidebar" aria-label="功能分组导航">
      <div className="sidebar-scroll">
        {NAV_GROUPS.map((group) => (
          <section className="sidebar-group" key={group.key}>
            <header className="sidebar-group-head">
              <span className="sidebar-group-order" aria-hidden="true">
                {group.order}
              </span>
              <h2 className="sidebar-group-label">{group.label}</h2>
            </header>

            <div className="sidebar-sub-list" role="group" aria-label={`${group.label}分组功能`}>
              {group.items.map((item) => {
                const isActive = item.key === activeTab;
                const isDone = item.stepKey !== null && snapshot.state.completed[item.stepKey];
                const isCoached = currentStep !== null && item.stepKey === currentStep;
                const className = [
                  'sidebar-sub',
                  isActive ? 'sidebar-sub-active' : '',
                  isCoached ? 'sidebar-sub-coached' : '',
                ]
                  .join(' ')
                  .trim();

                return (
                  <div className="sidebar-sub-slot" key={item.key}>
                    <button
                      type="button"
                      className={className}
                      aria-pressed={isActive}
                      aria-current={isActive ? 'page' : undefined}
                      data-coach-anchor={isCoached && currentStep ? currentStep : undefined}
                      onClick={() => onSelect(item.key)}
                    >
                      <span className="sidebar-sub-text">
                        <span className="sidebar-sub-label">
                          {item.label}
                          {isDone && (
                            <span className="sidebar-sub-check" aria-label="该引导步骤已完成">
                              ✓
                            </span>
                          )}
                        </span>
                        <span className="sidebar-sub-duty">{item.duty}</span>
                      </span>
                    </button>
                    {isCoached && currentStep !== null && (
                      <Coachmark stepKey={currentStep} onDismiss={dismissOnboardingCoachmark} />
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="sidebar-onboarding-slot">
        <OnboardingChecklist snapshot={snapshot} onNavigate={onSelect} />
      </div>
    </nav>
  );
}
