// S3 混合评分引擎的接口信封类型（新增文件，不改四张表）
import type { MatchResult } from './matchResults';

/** POST /api/match/:jobId 响应信封 */
export interface MatchResponse {
  source: 'fictional_seed';
  /** 引擎版本，规则/提示词变更时递增 */
  engineVersion: string;
  /** true 表示未走真实 LLM（无密钥 / 超时 / 校验失败），当前为离线分析快照 */
  degraded: boolean;
  /** 降级原因，便于排障与演示说明；在线成功时为 null */
  degradeReason:
    | 'llm_not_configured'
    | 'llm_unreachable'
    | 'llm_invalid_payload'
    | null;
  item: MatchResult;
}
