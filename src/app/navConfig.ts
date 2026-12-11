// S10 信息架构唯一事实来源：五个功能按「求职漏斗四级」分组，全前端禁止再硬编码第二份导航结构。
// 仅持有静态配置与查表纯函数，不访问 DOM、不持有运行时状态。
import type { OnboardingStepKey } from '@/features/onboarding/onboardingStore';

export type TabKey =
  | 'home'
  | 'jobs'
  | 'resume'
  | 'applications'
  | 'cluster'
  | 'compare'
  | 'applyKit';

/** S12 侧栏内联 SVG 图标键：由 SidebarIcons 按键返回零依赖内联 SVG */
export type NavIconKey =
  | 'home'
  | 'resume'
  | 'jobs'
  | 'cluster'
  | 'compare'
  | 'applications'
  | 'applyKit';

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
      { key: 'jobs', label: '岗位池', duty: '浏览外部真实校招岗与本地虚构示例 JD', stepKey: 's2_evidence', icon: 'jobs' },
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
      {
        key: 'applications',
        label: '投递追踪',
        duty: 'KPI/待办/七态表格与时间线一站式追踪',
        stepKey: 's4_track',
        icon: 'applications',
      },
      {
        key: 'applyKit',
        label: '网申助手',
        duty: '插件教学与档案字段一键复制填表',
        stepKey: null,
        icon: 'applyKit',
      },
    ],
  },
];

/**
 * S13 工作台首页：独立顶级入口，不混入五级漏斗（无 01–05 序号、stepKey 为 null）。
 * stepKey=null 表示首页是概览页，不参与 S10 四步使命打勾，也不产生 coachmark 锚点。
 */
export const HOME_TAB_KEY = 'home' as const;

export const HOME_NAV_ITEM: NavSubItem = {
  key: HOME_TAB_KEY,
  label: '工作台首页',
  duty: '求职进度与今日待办总览',
  stepKey: null,
  icon: 'home',
};

/** 首页始终排在查表首位，其后才是漏斗现有五项（NAV_GROUPS 顺序与内容保持不变） */
export const ALL_TAB_KEYS: TabKey[] = [
  HOME_TAB_KEY,
  ...NAV_GROUPS.flatMap((group) => group.items.map((item) => item.key)),
];

const ALL_SUB_ITEMS: NavSubItem[] = [
  HOME_NAV_ITEM,
  ...NAV_GROUPS.flatMap((group) => group.items),
];

export function findNavSubItem(tab: TabKey): NavSubItem | null {
  return ALL_SUB_ITEMS.find((item) => item.key === tab) ?? null;
}

export function findStepKeyByTab(tab: TabKey): OnboardingStepKey | null {
  return findNavSubItem(tab)?.stepKey ?? null;
}

export function findTabKeyByStep(stepKey: OnboardingStepKey): TabKey | null {
  return ALL_SUB_ITEMS.find((item) => item.stepKey === stepKey)?.key ?? null;
}
