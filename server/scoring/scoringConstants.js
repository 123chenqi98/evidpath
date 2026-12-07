// S3 评分引擎服务端常量（与 src/types/matchResults.ts 的 DIMENSION_WEIGHT 保持同值）
export const ENGINE_VERSION = 'hybrid-engine/v1';

export const DIMENSION_WEIGHT = {
  d1HardGate: 0.2,
  d2Skill: 0.2,
  d3Experience: 0.25,
  d4Quantitative: 0.2,
  d5RiskFit: 0.15,
};

// 维度固定输出顺序
export const DIMENSION_ORDER = [
  'd1HardGate',
  'd2Skill',
  'd3Experience',
  'd4Quantitative',
  'd5RiskFit',
];

export const VALID_VERDICTS = ['满足', '部分满足', '缺失', '硬伤'];
export const LLM_DIMENSIONS = ['d3Experience', 'd5RiskFit'];

// LLM 超时 15s，失败重试 1 次
export const LLM_TIMEOUT_MS = 15000;
export const LLM_MAX_RETRY = 1;
