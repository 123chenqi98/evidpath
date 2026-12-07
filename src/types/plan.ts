// S4 四步定向简历方案的数据契约（新增文件，不改 S1–S3 既有表字段）
// 循岗是「决策官」：只产出判断、取舍方向与应答框架，不代写整篇简历、不虚构经历。
import type { MatchDimension } from './matchResults';

/** 动作项类型：可表达项 / 需补强项 / 风险应对项 */
export type PlanActionType = '可表达项' | '需补强项' | '风险应对项';

/** 证据来源字段，对应 S3 DimensionScore 的字段，供前端定位证据卡 */
export type PlanSourceField = 'jdQuote' | 'candidateQuote' | 'deductions';

/** 单条定向动作建议 */
export interface PlanAction {
  /** 确定性动作 id，形如 s2SkillGap-a1 */
  actionId: string;
  /** 动作类型 */
  actionType: PlanActionType;
  /** 动作建议（要点级，不代写整段简历文字） */
  suggestion: string;
  /** 依据维度，关联 DimensionScore.dimension */
  basisDimension: MatchDimension;
  /** 来源引用取自依据维度的哪个字段 */
  sourceField: PlanSourceField;
  /** 来源引用：必须是依据维度 jdQuote/candidateQuote/deductions 的真实内容 */
  sourceQuote: string;
  /** 失分加权 = (100 - 维度分) × 维度权重，优先级排序口径 */
  scoreLoss: number;
  /** 步骤内优先级，按 scoreLoss 降序，从 1 开始 */
  priority: number;
}

/** 四步固定结构的步骤键 */
export type PlanStepKey =
  | 's1HardGate'
  | 's2SkillGap'
  | 's3ExperienceRewrite'
  | 's4RiskFrontload';

/** 单个步骤（纵向时间线的一节） */
export interface PlanStep {
  stepKey: PlanStepKey;
  title: string;
  items: PlanAction[];
}

/** 四步定向简历方案 */
export interface TargetedResumePlan {
  /** 结果 id，形如 PLAN-JOB-001 */
  id: string;
  jobId: string;
  candidateId: string;
  /** 方案引擎版本，规则/提示词变更时递增 */
  engineVersion: string;
  /** true 表示动作建议措辞未走真实 LLM，当前为离线确定性快照 */
  degraded: boolean;
  /** 四个步骤，顺序固定 */
  steps: PlanStep[];
}

/** POST /api/plan/:jobId 响应信封（与 S3 同风格） */
export interface PlanResponse {
  source: 'fictional_seed';
  engineVersion: string;
  degraded: boolean;
  degradeReason:
    | 'llm_not_configured'
    | 'llm_unreachable'
    | 'llm_invalid_payload'
    | null;
  item: TargetedResumePlan;
}
