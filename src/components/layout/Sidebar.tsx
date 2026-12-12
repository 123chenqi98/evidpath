// S12 深色分组侧边栏：桌面端为贴左视口的 224px 全高 sticky 分组导航，≤960px 由 CSS 切换为顶部横向可滚动芯片条。
// 同一套 DOM 两种形态，不做汉堡菜单、不弹弹窗。
// S22：旧锚点气泡/使命清单卡/进度环/锁定分组全部退役，侧栏不再消费 onboarding 快照；
// 仅保留 data-tour-anchor 漫游锚点与底部「重看新手漫游」按钮，折叠锁分组恒传 null。
// S39 认知减负：七个入口全部保留、只做收纳——分组头显式声明「可收起」（title + aria-label），
// 密度收紧后 1470 宽首屏完整可见、无纵向滚动；底部重放入口改为描边按钮并加图标，跳过后更容易找回。
// S49 移动端：≤768px 只留一行「功能导航 · 当前模块」开关，点开才展开全部七个入口与重放入口；
// 开关态只活在内存（无 localStorage），桌面端开关 display:none，DOM 与既有盒尺寸零影响。
import { useState } from 'react';
import { HOME_NAV_ITEM, HOME_TAB_KEY, NAV_GROUPS, findNavSubItem } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import { startTour, useOnboardingSnapshot } from '@/features/onboarding/onboardingStore';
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
  // S49 移动端抽屉开合：同样只活在内存，桌面端此状态不产生任何可见效果（开关 display:none）
  const [mobileOpen, setMobileOpen] = useState(false);
  // 漫游运行期间强制展开：六个漫游锚点全部挂在侧栏入口上，收起态会让聚光落到 0,0
  const tourActive = useOnboardingSnapshot().active;
  const navOpen = mobileOpen || tourActive;
  const activeLabel = findNavSubItem(activeTab)?.label ?? HOME_NAV_ITEM.label;

  // 移动端点选入口后顺手收起抽屉：桌面端开关不可见，该动作对桌面无副作用
  function handleSelect(tab: TabKey) {
    onSelect(tab);
    setMobileOpen(false);
  }

  return (
    <nav className="app-sidebar" aria-label="功能分组导航">
      <button
        type="button"
        className="sidebar-mobile-toggle"
        aria-expanded={navOpen}
        aria-controls="sidebar-nav-region"
        onClick={() => setMobileOpen((open) => !open)}
      >
        <span className="sidebar-mobile-toggle-icon" aria-hidden="true">
          ☰
        </span>
        <span className="sidebar-mobile-toggle-text">功能导航 · {activeLabel}</span>
        <span
          className={['sidebar-mobile-toggle-caret', navOpen ? 'sidebar-mobile-toggle-caret-open' : '']
            .join(' ')
            .trim()}
          aria-hidden="true"
        >
          ⌄
        </span>
      </button>
      <div
        id="sidebar-nav-region"
        className={['sidebar-scroll', navOpen ? 'sidebar-scroll-mobile-open' : ''].join(' ').trim()}
      >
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
            onClick={() => handleSelect(HOME_TAB_KEY)}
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
                aria-label={`${collapsed ? '展开' : '收起'}「${group.label}」分组`}
                title={collapsed ? `展开「${group.label}」分组（收纳起来的功能都还在）` : `收起「${group.label}」分组，减少干扰`}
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
                          onClick={() => handleSelect(item.key)}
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

        {/* 重放入口放在导航滚动区末尾：不再被 sticky 侧栏超出视口的那一段裁掉，首屏与移动端都能看到 */}
        <button
          type="button"
          className="sidebar-tour-replay"
          title="首次进入时跳过或关闭了漫游？随时可以在这里重看"
          onClick={startTour}
        >
          <span className="sidebar-tour-replay-icon" aria-hidden="true">
            ↻
          </span>
          <span className="sidebar-tour-replay-text">重看新手漫游</span>
        </button>
      </div>
    </nav>
  );
}
