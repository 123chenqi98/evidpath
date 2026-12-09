// S12 深色分组侧边栏：桌面端为贴左视口的 224px 全高 sticky 分组导航，≤960px 由 CSS 切换为顶部横向可滚动芯片条。
// 同一套 DOM 两种形态，不做汉堡菜单、不弹弹窗；coachmark 绝对定位锚定当前使命项，不占文档流。
// 分组折叠态仅组件内存承载（默认全展开，刷新还原），含当前 coachmark 步骤的分组强制展开不可折叠。
import { useState } from 'react';
import { HOME_NAV_ITEM, HOME_TAB_KEY, NAV_GROUPS } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import { Coachmark } from '@/features/onboarding/Coachmark';
import { OnboardingChecklist } from '@/features/onboarding/OnboardingChecklist';
import {
  ONBOARDING_STEP_KEYS,
  deriveProgress,
  dismissOnboardingCoachmark,
  nextPendingStep,
  type OnboardingSnapshot,
} from '@/features/onboarding/onboardingStore';
import { ProgressRing, SidebarIcon } from './SidebarIcons';
import {
  createInitialCollapse,
  findLockedGroupKey,
  isGroupCollapsed,
  toggleGroupCollapse,
  type SidebarCollapseState,
} from './sidebarCollapse';

interface SidebarProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
  snapshot: OnboardingSnapshot;
}

export function Sidebar({ activeTab, onSelect, snapshot }: SidebarProps) {
  // 正常流程锚定第一个未完成步骤；全部完成后重放时回退到首步重新提示
  const pendingStep = nextPendingStep(snapshot.state);
  const currentStep = snapshot.active ? (pendingStep ?? ONBOARDING_STEP_KEYS[0]) : null;
  // 进度环与底部清单共用同一份 onboarding 快照推导，不复制第二份数据源
  const progress = deriveProgress(snapshot.state);
  const lockedGroupKey = findLockedGroupKey(currentStep);

  // 折叠态只活在内存：无 localStorage、无持久化，刷新回到默认全展开
  const [collapse, setCollapse] = useState<SidebarCollapseState>(createInitialCollapse);

  return (
    <nav className="app-sidebar" aria-label="功能分组导航">
      <div className="sidebar-scroll">
        {/* S13 工作台首页：独立于五级漏斗之外的顶级入口，stepKey=null，不参与折叠/打勾/coachmark */}
        <div className="sidebar-home-slot">
          <button
            type="button"
            className={['sidebar-sub', activeTab === HOME_TAB_KEY ? 'sidebar-sub-active' : '']
              .join(' ')
              .trim()}
            aria-pressed={activeTab === HOME_TAB_KEY}
            aria-current={activeTab === HOME_TAB_KEY ? 'page' : undefined}
            onClick={() => onSelect(HOME_TAB_KEY)}
          >
            <span className="sidebar-sub-icon" aria-hidden="true">
              {HOME_NAV_ITEM.icon ? <SidebarIcon name={HOME_NAV_ITEM.icon} /> : null}
            </span>
            <span className="sidebar-sub-text">
              <span className="sidebar-sub-label">{HOME_NAV_ITEM.label}</span>
              <span className="sidebar-sub-duty">{HOME_NAV_ITEM.duty}</span>
            </span>
          </button>
        </div>

        {NAV_GROUPS.map((group) => {
          const collapsed = isGroupCollapsed(collapse, group.key, lockedGroupKey);
          const locked = group.key === lockedGroupKey;
          return (
            <section
              className={['sidebar-group', collapsed ? 'sidebar-group-collapsed' : ''].join(' ').trim()}
              key={group.key}
            >
              <button
                type="button"
                className="sidebar-group-head"
                aria-expanded={!collapsed}
                aria-disabled={locked || undefined}
                title={locked ? '含当前引导步骤，分组保持展开' : undefined}
                onClick={() =>
                  setCollapse((prev) => toggleGroupCollapse(prev, group.key, lockedGroupKey))
                }
              >
                <span className="sidebar-group-order" aria-hidden="true">
                  {group.order}
                </span>
                <span className="sidebar-group-label">{group.label}</span>
                <span
                  className={['sidebar-group-caret', collapsed ? 'sidebar-group-caret-collapsed' : '']
                    .join(' ')
                    .trim()}
                  aria-hidden="true"
                >
                  ⌄
                </span>
              </button>

              {!collapsed && (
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
                          <span className="sidebar-sub-icon" aria-hidden="true">
                            {item.icon ? <SidebarIcon name={item.icon} /> : null}
                          </span>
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
              )}
            </section>
          );
        })}
      </div>

      <div className="sidebar-onboarding-slot">
        <div className="sidebar-progress">
          <ProgressRing done={progress.done} total={progress.total} allDone={progress.allDone} />
          <span className="sidebar-progress-copy">
            <span className="sidebar-progress-label">新手使命进度</span>
            <span className="sidebar-progress-count">
              {progress.done}/{progress.total}
            </span>
          </span>
        </div>
        <OnboardingChecklist snapshot={snapshot} onNavigate={onSelect} />
      </div>
    </nav>
  );
}
