// S7 求职决策 Agent 集群：阶段蓝图唯一事实来源。
// 前端只能通过 GET /api/cluster/:jobId/blueprint 获取阶段定义，禁止在前端硬编码角色与职责。
// 纯静态常量，零 IO、零可变状态。

/** 五阶段固定编排顺序：筛选官 → 诊断官 → 规划官 → 面试官 → 追踪官 */
export const CLUSTER_STAGES = [
  { stageKey: 'screen', role: '筛选官', order: 1, gate: true },
  { stageKey: 'diagnose', role: '诊断官', order: 2, gate: true },
  { stageKey: 'plan', role: '规划官', order: 3, gate: true },
  { stageKey: 'interview', role: '面试官', order: 4, gate: true },
  { stageKey: 'track', role: '追踪官', order: 5, gate: true },
];

export const CLUSTER_ENGINE_VERSION = 'cluster-orchestrator/v1';

/** 各阶段一句话职责，随蓝图下发，前端不自行编写职责文案 */
export const STAGE_RESPONSIBILITY = {
  screen: '核对学历、届别、城市三项硬门槛，逐项给出通过结论并附原文证据',
  diagnose: '运行五维混合评分引擎，输出总分、决策档位与双向原文证据',
  plan: '基于评分证据链生成四步定向简历方案',
  interview: '基于 JD 与简历语料生成文字版面试题单与应答要点',
  track: '依据决策档位与风险标签生成入看板建议（只读，不自动建单）',
};
