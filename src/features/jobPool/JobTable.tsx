import type { JobTableRow } from './jobTableModel';

interface JobTableProps {
  rows: JobTableRow[];
  /** 点击岗位标题/详情：回传岗位 id，由 JobPool 解析为完整 Job 并打开 JobDrawer */
  onSelect: (jobId: string) => void;
}

/**
 * S24 岗位池密集表格：原生语义化 <table>（thead/tbody、scope="col"），不引入任何表格库。
 * D1 引擎隔离：远程岗（isRemote）行内只渲染官方外链，绝不出现决策集群/match 入口；
 * 种子岗不渲染外链，统一通过「详情」进入 JobDrawer，集群链路仍只存在于抽屉内。
 */
export function JobTable({ rows, onSelect }: JobTableProps) {
  return (
    <div className="job-table-wrap">
      <table className="job-table">
        <thead>
          <tr>
            <th scope="col" className="job-table-col-company">
              公司
            </th>
            <th scope="col" className="job-table-col-title">
              招聘岗位
            </th>
            <th scope="col" className="job-table-col-city">
              地点
            </th>
            <th scope="col" className="job-table-col-cohort">
              届别
            </th>
            <th scope="col" className="job-table-col-edu">
              学历
            </th>
            <th scope="col" className="job-table-col-deadline">
              网申截止
            </th>
            <th scope="col" className="job-table-col-actions">
              操作
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className="job-table-col-company">
                <span className="job-table-company">{row.company}</span>
                <span className="job-table-tag-row">
                  {row.sourceLabel && (
                    <span className="job-table-source-tag">{row.sourceLabel}</span>
                  )}
                  <span className="job-table-type-tag">{row.recruitType}</span>
                </span>
              </td>

              <td className="job-table-col-title">
                <button
                  type="button"
                  className="job-table-title-btn"
                  onClick={() => onSelect(row.id)}
                  aria-label={`查看 ${row.title} 解析详情`}
                >
                  {row.title}
                </button>
                {row.skillTags.length > 0 && (
                  <span className="job-table-tag-row job-table-skill-row">
                    {row.skillTags.map((skill) => (
                      <span key={skill} className="job-table-skill-tag">
                        {skill}
                      </span>
                    ))}
                  </span>
                )}
              </td>

              <td className="job-table-col-city">
                <span className="job-table-city-text">{row.city}</span>
              </td>
              <td className="job-table-col-cohort">{row.cohort}</td>
              <td className="job-table-col-edu">{row.education}</td>
              <td className="job-table-col-deadline">{row.deadline}</td>

              <td className="job-table-col-actions">
                <div className="job-table-actions">
                  <button
                    type="button"
                    className="job-table-detail-btn"
                    onClick={() => onSelect(row.id)}
                  >
                    详情
                  </button>
                  {/* D1：远程岗仅官方外链跳转，不代填代投、不进本地状态机/集群引擎 */}
                  {row.isRemote && (
                    <>
                      {/* S31：明确已截止则收口为不可点击态（span 无 href/无事件 + aria-disabled），
                          复用既有 remote-apply-btn-disabled 禁用视觉；open/unknown 维持投递入口，unknown 不拦截 */}
                      {row.applyUrl && row.deadlineStatus === 'closed' && (
                        <span className="remote-apply-btn-disabled" aria-disabled="true">
                          已截止
                        </span>
                      )}
                      {row.applyUrl && row.deadlineStatus !== 'closed' && (
                        <a
                          className="job-table-apply-btn"
                          href={row.applyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          立即投递
                        </a>
                      )}
                      {/* 公告链接只要存在就保留可点，已截止仍可查看公告原文 */}
                      {row.announcementUrl && (
                        <a
                          className="job-table-announce-link"
                          href={row.announcementUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          公告
                        </a>
                      )}
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
