// S12 侧栏图标：按 NavIconKey 返回内联 SVG 的纯组件，零第三方依赖，全部 aria-hidden、currentColor 描边。
// 进度环同样为内联 SVG，描边偏移随 deriveProgress 的 done/total 变化，盒尺寸恒定、不引起重排。
import type { ReactNode } from 'react';
import type { NavIconKey } from '@/app/navConfig';

interface SidebarIconProps {
  name: NavIconKey;
  className?: string;
}

const ICON_PATHS: Record<NavIconKey, ReactNode> = {
  // 工作台首页：房屋（屋顶 + 墙体 + 门）
  home: (
    <>
      <path d="M4.5 11 12 4.5 19.5 11" />
      <path d="M6.5 10v9.5h11V10" />
      <path d="M10.5 19.5v-5h3v5" />
    </>
  ),
  // 简历：文档 + 文本行
  resume: (
    <>
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4" />
      <path d="M9.5 12h5M9.5 15.5h5M9.5 19h3" />
    </>
  ),
  // 岗位池：公文包
  jobs: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M8.5 7.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.5" />
      <path d="M3.5 12.5h17" />
    </>
  ),
  // 决策集群：中心节点 + 四角色节点
  cluster: (
    <>
      <circle cx="12" cy="12" r="2.4" />
      <circle cx="5.5" cy="5.5" r="1.8" />
      <circle cx="18.5" cy="5.5" r="1.8" />
      <circle cx="5.5" cy="18.5" r="1.8" />
      <circle cx="18.5" cy="18.5" r="1.8" />
      <path d="M7 6.8 10.4 10.6M17 6.8 13.6 10.6M7 17.2l3.4-3.8M17 17.2l-3.4-3.8" />
    </>
  ),
  // 对比决策：双栏对照
  compare: (
    <>
      <path d="M4 4h6.5v16H4zM13.5 4H20v16h-6.5z" />
      <path d="M7 8.5h.5M7 12h.5M7 15.5h.5M16.5 8.5H17M16.5 12H17M16.5 15.5H17" />
    </>
  ),
  // 投递追踪：三列看板
  applications: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9 4.5v15M15 4.5v15" />
      <path d="M5.5 8.5h2M11.5 8.5h2M17.5 8.5h.5" />
    </>
  ),
  // 网申助手：剪贴板表单（板体 + 顶夹 + 行线）
  applyKit: (
    <>
      <rect x="6" y="5" width="12" height="16" rx="2" />
      <rect x="9.5" y="3" width="5" height="3.4" rx="1" />
      <path d="M9.5 11.5h5M9.5 15h5M9.5 18.5h3" />
    </>
  ),
};

export function SidebarIcon({ name, className }: SidebarIconProps) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

interface ProgressRingProps {
  done: number;
  total: number;
  allDone: boolean;
}

const RING_RADIUS = 15;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function ProgressRing({ done, total, allDone }: ProgressRingProps) {
  const ratio = total === 0 ? 0 : done / total;
  return (
    <span className="sidebar-progress-ring" role="img" aria-label={`使命进度 ${done}/${total}`}>
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" focusable="false">
        <circle
          className="sidebar-progress-ring-track"
          cx="18"
          cy="18"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
        />
        <circle
          className="sidebar-progress-ring-value"
          cx="18"
          cy="18"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE * (1 - ratio)}
        />
      </svg>
      <span className="sidebar-progress-ring-num" aria-hidden="true">
        {allDone ? '✓' : done}
      </span>
    </span>
  );
}
