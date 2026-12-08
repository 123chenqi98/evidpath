// S8 多岗位横向对比决策台常量（阈值集中声明，禁止散落魔法数字）
export const COMPARE_MIN = 2;
export const COMPARE_MAX = 5;
export const COMPARE_ENGINE_VERSION = 'compare-desk/v1';

// 分数分桶（供分布与推荐口径使用，阈值集中声明，禁止散落魔法数字）
export const SCORE_BUCKETS = [
  { key: 'high', min: 90, label: '90-100' },
  { key: 'mid', min: 75, label: '75-89' },
  { key: 'low', min: 0, label: '0-74' },
];
