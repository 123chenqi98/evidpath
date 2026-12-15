// 只读联表拼装：岗位标题/公司/城市放进 job 嵌套对象，不改 Application 本体。
// S56 起岗位事实源是聚合目录快照，字段按 jobId 从目录补齐。
// S59b：补 company，投递追踪页「公司 + 岗位」才能渲染；目录里取不到公司时显式 null，不猜测。
// decision 角标仅对本进程内已生成过 MatchResult 的岗位出现。
import { getGeneratedDecision } from './matchRegistry.js';

export function assembleApplicationView(record, catalogItems = []) {
  const job = catalogItems.find((item) => item.id === record.jobId);
  const jobRef = {
    jobId: record.jobId,
    title: job ? job.title : null,
    company: job && typeof job.company === 'string' ? job.company : null,
    city: job ? job.city : null,
  };
  const decision = getGeneratedDecision(record.jobId);
  if (decision !== undefined) {
    jobRef.decision = decision;
  }
  return { ...record, job: jobRef };
}
