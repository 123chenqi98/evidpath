/**
 * S58 岗位摘要卡：选岗条之后、五阶段链路之前的可核验岗位事实。
 * 字段全部来自已加载的真实岗位数据（复用 jobTableModel.buildJobRow），不发起任何请求。
 */
import type { Job } from '@/types';
import { buildJobRow } from '@/features/jobPool/jobTableModel';

function display(value: string | null | undefined): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || '—';
}

interface ClusterJobSummaryProps {
  job: Job;
}

export function ClusterJobSummary({ job }: ClusterJobSummaryProps) {
  const row = buildJobRow(job);
  const deadlineText =
    row.deadlineStatus === 'closed' ? `${row.deadline}（已截止）` : row.deadline;

  return (
    <section className="cluster-job-summary" aria-label="已选岗位摘要">
      <div className="cluster-summary-head">
        <h3 className="cluster-summary-company">{display(row.company)}</h3>
        <span className="cluster-summary-source">{display(row.sourceLabel) || '岗位目录'}</span>
      </div>
      <p className="cluster-summary-title" title={row.title}>
        {display(row.title)}
      </p>
      <dl className="cluster-summary-grid">
        <div className="cluster-summary-item">
          <dt>城市</dt>
          <dd>{display(row.city)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>学历门槛</dt>
          <dd>{display(row.education)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>届别</dt>
          <dd>{display(row.cohort)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>招聘类型</dt>
          <dd>{display(row.recruitType)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>行业</dt>
          <dd>{display(row.industry)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>企业性质</dt>
          <dd>{display(row.companyNature)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>网申截止</dt>
          <dd>{display(deadlineText)}</dd>
        </div>
        <div className="cluster-summary-item">
          <dt>官方外链</dt>
          <dd>
            {row.applyUrl ? (
              <a
                className="cluster-summary-link"
                href={row.applyUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                去官方投递
              </a>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}
