// S5 投递状态机：七态合法流转的唯一权威定义。
// 纪律：流转规则集中在本文件，路由只做调用，禁止在路由里散落状态判断。
// 纯函数模块，不依赖 node API，便于单测全枚举。

/** 七态枚举（与 src/types/applications.ts 的 ApplicationStatus 严格对齐，禁止改值） */
export const APPLICATION_STATUSES = [
  '待投递',
  '已投递',
  '笔试',
  '面试中',
  'Offer',
  '已拒绝',
  '已关闭',
];

/** 终态：进入后不可再流转 */
export const TERMINAL_STATUSES = ['Offer', '已拒绝', '已关闭'];

/**
 * 合法流转表：
 * - 主链：待投递 → 已投递 → 笔试 → 面试中 → Offer
 * - 笔试 / 面试中可 → 已拒绝
 * - 任意进行态可 → 已关闭
 * - 终态（Offer / 已拒绝 / 已关闭）无任何合法目标
 */
const TRANSITIONS = {
  待投递: ['已投递', '已关闭'],
  已投递: ['笔试', '已关闭'],
  笔试: ['面试中', '已拒绝', '已关闭'],
  面试中: ['Offer', '已拒绝', '已关闭'],
  Offer: [],
  已拒绝: [],
  已关闭: [],
};

/** 非法流转错误：code 固定，message 必须带出当前态与目标态 */
export class IllegalStatusTransitionError extends Error {
  constructor(from, to) {
    super(`非法状态流转：当前态「${from}」不能变更为「${to}」`);
    this.name = 'IllegalStatusTransitionError';
    this.code = 'illegal_status_transition';
    this.from = from;
    this.to = to;
  }
}

export function isValidStatus(status) {
  return typeof status === 'string' && APPLICATION_STATUSES.includes(status);
}

export function isTerminalStatus(status) {
  return TERMINAL_STATUSES.includes(status);
}

export function canTransition(from, to) {
  if (!isValidStatus(from) || !isValidStatus(to)) return false;
  return TRANSITIONS[from].includes(to);
}

/** 返回某状态的全部合法目标（拷贝，防止外部改表） */
export function nextStatuses(from) {
  if (!isValidStatus(from)) return [];
  return [...TRANSITIONS[from]];
}

/** 断言式校验：非法流转直接抛 IllegalStatusTransitionError，由路由映射为 409 */
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new IllegalStatusTransitionError(from, to);
  }
}
