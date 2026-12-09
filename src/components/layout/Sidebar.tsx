// S12 深色分组侧边栏：桌面端为贴左视口的 224px 全高 sticky 分组导航，≤960px 由 CSS 切换为顶部横向可滚动芯片条。
// 同一套 DOM 两种形态，不做汉堡菜单、不弹弹窗。
// S22：旧锚点气泡/使命清单卡/进度环/锁定分组全部退役，侧栏不再消费 onboarding 快照；
// 仅保留 data-tour-anchor 漫游锚点与底部极简「重放产品漫游」文字按钮，折叠锁分组恒传 null。
import { useState } from 'react';
import { HOME_NAV_ITEM, HOME_TAB_KEY, NAV_GROUPS } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import { startTour } from '@/features/onboarding/onboardingStore';
import { SidebarIcon } from './SidebarIcons';
import {
  createInitialCollapse,
  isGroupCollapsed,
  toggleGroupCollapse,
  type SidebarCollapseState,
} from './sidebarCollapse';

interface SidebarProps {
  activeTab: TabKey;
  onSelect: (tab: TabKey) => void;
}

export function Sidebar({ activeTab, onSelect }: SidebarProps) {
  // 折叠态只活在内存：无 localStorage、无持久化，刷新回到默认全展开
  const [collapse, setCollapse] = useState<SidebarCollapseState>(createInitialCollapse);

  return (
    <nav className="app-sidebar" aria-label="功能分组导航">
      <div className="sidebar-scroll">
        {/* S13 工作台首页：独立于五级漏斗之外的顶级入口，data-tour-anchor 承接漫游首步聚光 */}
        <div className="sidebar-home-slot">
          <button
            type="button"
            className={['sidebar-sub', activeTab === HOME_TAB_KEY ? 'sidebar-sub-active' : '']
              .join(' ')
              .trim()}
            aria-pressed={activeTab === HOME_TAB_KEY}
            aria-current={activeTab === HOME_TAB_KEY ? 'page' : undefined}
            data-tour-anchor={HOME_TAB_KEY}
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
          // 锁定机制随旧锚点气泡退役：findLockedGroupKey 作为通用工具保留在 sidebarCollapse，调用恒传 null
          const collapsed = isGroupCollapsed(collapse, group.key, null);
          return (
            <section
              className={['sidebar-group', collapsed ? 'sidebar-group-collapsed' : ''].join(' ').trim()}
              key={group.key}
            >
              <button
                type="button"
                className="sidebar-group-head"
                aria-expanded={!collapsed}
                onClick={() => setCollapse((prev) => toggleGroupCollapse(prev, group.key, null))}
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
                    const className = ['sidebar-sub', isActive ? 'sidebar-sub-active' : '']
                      .join(' ')
                      .trim();

                    return (
                      <div className="sidebar-sub-slot" key={item.key}>
                        <button
                          type="button"
                          className={className}
                          aria-pressed={isActive}
                          aria-current={isActive ? 'page' : undefined}
                          data-tour-anchor={item.key}
                          onClick={() => onSelect(item.key)}
                        >
                          <span className="sidebar-sub-icon" aria-hidden="true">
                            {item.icon ? <SidebarIcon name={item.icon} /> : null}
                          </span>
                          <span className="sidebar-sub-text">
                            <span className="sidebar-sub-label">{item.label}</span>
                            <span className="sidebar-sub-duty">{item.duty}</span>
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <button type="button" className="sidebar-tour-replay" onClick={startTour}>
        重放产品漫游
      </button>
    </nav>
  );
}
