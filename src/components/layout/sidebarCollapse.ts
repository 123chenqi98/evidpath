// S12 侧栏分组折叠纯逻辑：不访问 DOM、不接触 localStorage，折叠态只由组件内存承载（刷新回到默认全展开）。
// 硬不变量：含当前 coachmark 引导步骤的分组强制展开，任何折叠动作对该分组均返回原状态。
import { NAV_GROUPS } from '@/app/navConfig';
import type { OnboardingStepKey } from '@/features/onboarding/onboardingStore';

/** key 为 NavGroup.key，true 表示已折叠；缺省即展开 */
export type SidebarCollapseState = Record<string, boolean>;

export function createInitialCollapse(): SidebarCollapseState {
  return {};
}

/** 找到包含当前 coachmark 步骤的分组 key；无进行中步骤时返回 null */
export function findLockedGroupKey(currentStep: OnboardingStepKey | null): string | null {
  if (currentStep === null) return null;
  const group = NAV_GROUPS.find((candidate) =>
    candidate.items.some((item) => item.stepKey === currentStep),
  );
  return group ? group.key : null;
}

/** 锁定分组永远视为展开；其余分组按内存折叠态判断 */
export function isGroupCollapsed(
  state: SidebarCollapseState,
  groupKey: string,
  lockedGroupKey: string | null,
): boolean {
  if (groupKey === lockedGroupKey) return false;
  return state[groupKey] === true;
}

/** 切换折叠态；对锁定分组的折叠请求原样返回，保证 coachmark 锚点始终可见 */
export function toggleGroupCollapse(
  state: SidebarCollapseState,
  groupKey: string,
  lockedGroupKey: string | null,
): SidebarCollapseState {
  if (groupKey === lockedGroupKey) return state;
  return { ...state, [groupKey]: !state[groupKey] };
}
