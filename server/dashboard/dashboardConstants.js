// S9 求职全景仪表盘常量（阈值集中声明，禁止散落魔法数字）
export const DASHBOARD_ENGINE_VERSION = 'dashboard/v1';

// 能力缺口判定阈值：维度得分低于该值计入缺口（集中声明，禁止魔法数字）
export const GAP_SCORE_THRESHOLD = 70;

// 总分分桶（与 compareConstants 的口径保持同值，本模块独立声明以解耦 S8 模块）
export const SCORE_BUCKETS = [
  { key: 'high', min: 90, label: '90-100' },
  { key: 'mid', min: 75, label: '75-89' },
  { key: 'low', min: 0, label: '0-74' },
];
