// 循岗 EvidPath · S4 定向方案/题单引擎服务端常量
// 与 src/types/plan.ts、src/types/interview.ts 的枚举保持同值；纯静态、零外部状态。

export const PLAN_ENGINE_VERSION = 'planning-engine/v1';

// 四步固定结构（顺序即输出顺序）
export const PLAN_STEPS = [
  { stepKey: 's1HardGate', title: '第一步 · 硬门槛核对' },
  { stepKey: 's2SkillGap', title: '第二步 · 技能缺口补强' },
  { stepKey: 's3ExperienceRewrite', title: '第三步 · 经历定向重写' },
  { stepKey: 's4RiskFrontload', title: '第四步 · 风险前置应对' },
];

export const PLAN_ACTION_TYPES = {
  express: '可表达项',
  strengthen: '需补强项',
  risk: '风险应对项',
};

// 近义技能映射：仅当候选人真实拥有右侧近义技能时才产出表达建议，
// 禁止把候选人不会的 JD 技能直接写进简历。key 为 JD 必备技能标准名。
export const NEAR_SKILL_MAP = {
  统计学: ['描述性统计', '回归分析'],
};

// 题单三组固定结构
export const INTERVIEW_GROUPS = [
  { groupType: 'jd职责', title: 'JD 职责题' },
  { groupType: '经历深挖', title: '经历深挖题' },
  { groupType: '风险压力', title: '风险压力题' },
];

// 各题组题量口径
export const INTERVIEW_LIMITS = {
  jdMin: 3,
  jdMax: 4,
  expMin: 3,
  expMax: 4,
  riskMax: 3,
};
