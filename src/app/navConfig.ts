// S10 信息架构唯一事实来源：六个功能按「求职漏斗五级」分组，全前端禁止再硬编码第二份导航结构。
// 仅持有静态配置与查表纯函数，不访问 DOM、不持有运行时状态。
import type { OnboardingStepKey } from '@/features/onboarding/onboardingStore';

export type TabKey = 'jobs' | 'resume' | 'applications' | 'cluster' | 'compare' | 'dashboard';

/** S12 侧栏内联 SVG 图标键：由 SidebarIcons 按键返回零依赖内联 SVG */
export type NavIconKey = 'resume' | 'jobs' | 'cluster' | 'compare' | 'applications' | 'dashboard';

export interface NavSubItem {
  key: TabKey;
  label: string;
  /** 13px 职责副标题 */
  duty: string;
  /** 关联的新手引导步骤；无使命步骤的功能为 null（不显示对勾与 coachmark） */
  stepKey: OnboardingStepKey | null;
  /** S12 侧栏图标键（可选，缺省时不渲染图标但保留固定图标槽位） */
  icon?: NavIconKey;
}

export interface NavGroup {
  /** 等宽数字序号，固定两位 */
  order: string;
  key: string;
  label: string;
  items: NavSubItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    order: '01',
    key: 'prep',
    label: '准备',
    items: [
      { key: 'resume', label: '简历解析', duty: '解析简历形成结构化档案', stepKey: 's1_resume', icon: 'resume' },
    ],
  },
  {
    order: '02',
    key: 'discover',
    label: '发现',
    items: [
      { key: 'jobs', label: '岗位池', duty: '浏览虚构 JD 与硬门槛', stepKey: 's2_evidence', icon: 'jobs' },
    ],
  },
  {
    order: '03',
    key: 'decide',
    label: '决策',
    items: [
      { key: 'cluster', label: '决策集群', duty: '证据化评分与五角色门禁', stepKey: 's3_cluster', icon: 'cluster' },
      { key: 'compare', label: '对比决策', duty: '多岗位横向证据取舍', stepKey: null, icon: 'compare' },
    ],
  },
  {
    order: '04',
    key: 'track',
    label: '追踪',
    items: [
      { key: 'applications', label: '投递看板', duty: '七态状态机跟踪投递', stepKey: 's4_track', icon: 'applications' },
    ],
  },
  {
    order: '05',
    key: 'review',
    label: '复盘',
    items: [
      { key: 'dashboard', label: '全景仪表盘', duty: '漏斗/分布/缺口/待办总览', stepKey: null, icon: 'dashboard' },
    ],
  },
];

export const ALL_TAB_KEYS: TabKey[] = NAV_GROUPS.flatMap((group) =>
  group.items.map((item) => item.key),
);

const ALL_SUB_ITEMS: NavSubItem[] = NAV_GROUPS.flatMap((group) => group.items);

export function findNavSubItem(tab: TabKey): NavSubItem | null {
  return ALL_SUB_ITEMS.find((item) => item.key === tab) ?? null;
}

export function findStepKeyByTab(tab: TabKey): OnboardingStepKey | null {
  return findNavSubItem(tab)?.stepKey ?? null;
}

export function findTabKeyByStep(stepKey: OnboardingStepKey): TabKey | null {
  return ALL_SUB_ITEMS.find((item) => item.stepKey === stepKey)?.key ?? null;
}
