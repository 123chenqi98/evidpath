// S4 文字版面试题单的数据契约（新增文件，不改 S1–S3 既有表字段）
// 仅做文字题单：不做语音、实时对话、ASR/TTS。
// 题目骨架由 ParsedJobProfile + ParsedResume 确定性拼装，LLM 仅润色题干与考察意图。

/** 题目类型：JD 职责 / 经历深挖 / 风险压力 */
export type InterviewQuestionType = 'jd职责' | '经历深挖' | '风险压力';

/** 单道面试题 */
export interface InterviewQuestion {
  /** 确定性题目 id，形如 jd-JOB-001-1 */
  questionId: string;
  questionType: InterviewQuestionType;
  /** 题干 */
  stem: string;
  /** 考察意图 */
  intent: string;
  /** 应答要点：每条必须基于简历已有事实或 JD 原文，禁止编造新项目/新数据 */
  answerPoints: string[];
  /** 支撑该题要点的原文引用（JD 原文或简历语料的真实子串） */
  evidenceQuote: string;
}

/** 题组（三类各一组） */
export interface InterviewQuestionGroup {
  groupType: InterviewQuestionType;
  title: string;
  questions: InterviewQuestion[];
}

/** 文字版面试题单 */
export interface InterviewPrep {
  /** 结果 id，形如 INTERVIEW-JOB-001 */
  id: string;
  jobId: string;
  candidateId: string;
  engineVersion: string;
  /** true 表示题干润色未走真实 LLM，当前为离线确定性快照 */
  degraded: boolean;
  /** 三个题组，顺序固定：JD 职责 → 经历深挖 → 风险压力 */
  groups: InterviewQuestionGroup[];
}

/** POST /api/interview/:jobId 响应信封（与 S3 同风格） */
export interface InterviewResponse {
  source: 'fictional_seed';
  engineVersion: string;
  degraded: boolean;
  degradeReason:
    | 'llm_not_configured'
    | 'llm_unreachable'
    | 'llm_invalid_payload'
    | null;
  item: InterviewPrep;
}
