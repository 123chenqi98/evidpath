// 前端状态机镜像：仅用于按钮置灰/菜单禁用等 UI 预判。
// 权威强制点在服务端 server/applications/statusMachine.js，非法流转仍由 409 兜底。
import type { ApplicationStatus } from '@/types';

/** 投递追踪七态的固定列序 */
export const STATUS_ORDER: ApplicationStatus[] = [
  '待投递',
  '已投递',
  '笔试',
  '面试中',
  'Offer',
  '已拒绝',
  '已关闭',
];

export const TERMINAL_STATUSES: ApplicationStatus[] = ['Offer', '已拒绝', '已关闭'];

export const STATUS_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  待投递: ['已投递', '已关闭'],
  已投递: ['笔试', '已关闭'],
  笔试: ['面试中', '已拒绝', '已关闭'],
  面试中: ['Offer', '已拒绝', '已关闭'],
  Offer: [],
  已拒绝: [],
  已关闭: [],
};

/** 主链「推进到下一态」的单一目标；终态返回 null */
export function nextPrimaryStatus(from: ApplicationStatus): ApplicationStatus | null {
  switch (from) {
    case '待投递':
      return '已投递';
    case '已投递':
      return '笔试';
    case '笔试':
      return '面试中';
    case '面试中':
      return 'Offer';
    default:
      return null;
  }
}

export function isTerminal(status: ApplicationStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
