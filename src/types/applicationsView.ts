// S5 投递追踪视图类型：独立新增文件，不回改 S1 冻结的 applications.ts。
// Application 本体字段保持不动，联表信息放在 job 嵌套对象里。
import type { Application, MatchDecision } from '@/types';

/** 只读联表信息：岗位标题/城市来自 jobs.json 或创建时快照，decision 仅在生成过匹配时出现 */
export interface ApplicationJobRef {
  jobId: string;
  title: string | null;
  city: string | null;
  decision?: MatchDecision;
  /** S54 岗位快照：真实目录岗位下架后仍可读 */
  company?: string | null;
  applyUrl?: string | null;
  source?: string | null;
}

/** 投递时冻结的简历版本引用：之后换默认版本不改历史 */
export interface ApplicationResumeRef {
  id: string;
  name: string;
}

/** GET /api/applications 列表元素：Application 外壳 + job 联表对象 */
export interface ApplicationView extends Application {
  job: ApplicationJobRef;
  resumeVersion?: ApplicationResumeRef | null;
}

export interface ApplicationsListResponse {
  source: 'fictional_seed' | 'user_store';
  count: number;
  items: ApplicationView[];
}

export interface ApplicationMutationResponse {
  source: 'fictional_seed';
  item: ApplicationView;
}

export interface DemoResetResponse {
  reset: true;
  applicationCount: number;
}

/** 新接口错误码，与服务端 {error:{code,message}} 信封对齐 */
export type ApplicationErrorCode =
  | 'illegal_status_transition'
  | 'duplicate_active_application'
  | 'unknown_job'
  | 'unknown_status'
  | 'invalid_request_body'
  | 'application_not_found';
