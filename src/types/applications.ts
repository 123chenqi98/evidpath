// 表 4 · applications：投递记录（本会话仅定义类型，不实现逻辑）
import type { ISOTimestamp } from './common';

/** 投递状态枚举（本地状态机，S5 投递看板会话实现流转） */
export type ApplicationStatus =
  | '待投递'
  | '已投递'
  | '笔试'
  | '面试中'
  | 'Offer'
  | '已拒绝'
  | '已关闭';

export interface Application {
  /** 记录 id，形如 APP-0001 */
  id: string;
  jobId: string;
  candidateId: string;
  status: ApplicationStatus;
  /** 首次投递时间，未投递时为 null */
  appliedAt: ISOTimestamp | null;
  /** 最近状态变更时间 */
  updatedAt: ISOTimestamp;
  /** 备注 */
  note: string;
}
