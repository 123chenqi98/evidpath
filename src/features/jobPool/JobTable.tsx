import type { JobTableRow } from './jobTableModel';
import { canonicalizeNatureToken, splitOriginMultiValue } from './jobPoolFilter';

/** 缺失值统一文案：接口字段为空/null 时如实显示「未注明」，绝不留空或编造。 */
const UNKNOWN_TEXT = '未注明';

function displayOrUnknown(value: string | null | undefined): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text : UNKNOWN_TEXT;
}

/** S57 行业/性质 chip：固定顺序（行业在前、性质在后），最多两枚；缺失显式「未注明」。 */
function OrgChips({ row }: { row: JobTableRow }) {
  const industryMissing = !row.industry;
  const natureRaw = row.companyNature;
  const natureFirst = natureRaw ? splitOriginMultiValue(natureRaw)[0] ?? natureRaw : '';
  const natureText = natureFirst ? canonicalizeNatureToken(natureFirst) : '';
  const chips: Array<{ key: string; text: string; title: string; unknown: boolean }> = [
    {
      key: 'industry',
      text: displayOrUnknown(row.industry),
      title: row.industry ?? 'origin.industry 缺失',
      unknown: industryMissing,
    },
    {
      key: 'nature',
      text: natureText || UNKNOWN_TEXT,
      title: natureRaw ? natureRaw : 'origin.companyNature 缺失',
      unknown: !natureRaw,
    },
  ];
  return (
    <span className="job-table-tag-row s57-org-row">
      {chips.slice(0, 2).map((chip) => (
        <span
          className={`s57-org-chip${chip.unknown ? ' is-unknown' : ''}`}
          key={chip.key}
          title={chip.title}
        >
          {chip.text}
        </span>
      ))}
    </span>
  );
}

interface JobTableProps {
  rows: JobTableRow[];
  /** 点击岗位标题/详情/整行：回传岗位 id，由 JobPool 解析为完整 Job 并打开 JobDrawer */
  onSelect: (jobId: string) => void;
  /** S40 对比多选：仅非远程岗可勾选，选中集合由 JobPool 持有 */
  selectedIds: readonly string[];
  onToggleSelect: (jobId: string) => void;
  /** 已达对比上限：未选中的复选框禁用，已选中的仍可取消 */
  compareFull: boolean;
  /** S40 收藏：会话内保持，收藏态由 JobPool 持有 */
  favoriteIds: readonly string[];
  onToggleFavorite: (jobId: string) => void;
}

/**
 * S24 岗位池密集表格：原生语义化 <table>（thead/tbody、scope="col"），不引入任何表格库。
 * D1 引擎隔离：远程岗（isRemote）行内只渲染官方外链，绝不出现决策集群/match 入口；
 * 种子岗不渲染外链，统一通过「详情」进入 JobDrawer，集群链路仍只存在于抽屉内。
 * S40：整行任意非交互区域可点开详情；行内按钮与官方外链一律 stopPropagation，
 * 既不触发行点击、也不改变外链与 S31 截止门禁的既有行为。
 */
export function JobTable({
  rows,
  onSelect,
  selectedIds,
  onToggleSelect,
  compareFull,
  favoriteIds,
  onToggleFavorite,
}: JobTableProps) {
  const selected = new Set(selectedIds);
  const favorites = new Set(favoriteIds);

  return (
    <div className="job-table-wrap">
      <table className="job-table">
        <thead>
          <tr>
            <th scope="col" className="job-table-col-select">
              对比
            </th>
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
          {rows.map((row) => {
            const isSelected = selected.has(row.id);
            const isFavorite = favorites.has(row.id);
            return (
              <tr key={row.id} className="job-table-row" onClick={() => onSelect(row.id)}>
                <td className="job-table-col-select" data-label="对比">
                  <input
                    type="checkbox"
                    className="job-select-check"
                    checked={isSelected}
                    disabled={row.isRemote || (!isSelected && compareFull)}
                    title={
                      row.isRemote
                        ? '远程校招岗仅展示与官方外链投递，不进入对比'
                        : '勾选后可一键对比所选岗位'
                    }
                    aria-label={`选择 ${row.title} 加入对比`}
                    // 勾选属于行内交互：阻止冒泡，避免同时触发整行点击开抽屉
                    onClick={(event) => event.stopPropagation()}
                    onChange={() => onToggleSelect(row.id)}
                  />
                </td>

                <td className="job-table-col-company" data-label="公司">
                  <span className="job-table-company">{row.company}</span>
                  <span className="job-table-tag-row">
                    {row.sourceLabel && (
                      <span className="job-table-source-tag">{row.sourceLabel}</span>
                    )}
                    <span className="job-table-type-tag">{row.recruitType}</span>
                  </span>
                  <OrgChips row={row} />
                </td>

                <td className="job-table-col-title" data-label="岗位">
                  <button
                    type="button"
                    className="job-table-title-btn s57-title-btn"
                    title={row.title}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSelect(row.id);
                    }}
                    aria-label={`查看 ${row.title} 解析详情`}
                  >
                    <span className="s57-title-headline">{row.titleHeadline || row.title}</span>
                    {row.titleCount > 1 && (
                      <em className="s57-title-more">等 {row.titleCount} 项</em>
                    )}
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

                <td className="job-table-col-city" data-label="地点">
                  <span className="job-table-city-text">{row.city}</span>
                </td>
                <td className="job-table-col-cohort" data-label="届别">
                  <span className={row.cohort ? undefined : 's57-cell-unknown'}>
                    {row.cohort || UNKNOWN_TEXT}
                  </span>
                </td>
                <td className="job-table-col-edu" data-label="学历">
                  <span
                    className={!row.education || row.education === UNKNOWN_TEXT ? 's57-cell-unknown' : undefined}
                  >
                    {row.education || UNKNOWN_TEXT}
                  </span>
                </td>
                <td className="job-table-col-deadline" data-label="截止">
                  <span className={row.deadline === '—' ? 's57-deadline-unknown' : undefined}>
                    {row.deadline === '—' ? '未注明' : row.deadline}
                  </span>
                </td>

                <td className="job-table-col-actions" data-label="操作">
                  <div className="job-table-actions">
                    <button
                      type="button"
                      className="job-table-detail-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelect(row.id);
                      }}
                    >
                      详情
                    </button>
                    {/* S40 收藏：纯本地会话标记，不影响投递与截止门禁 */}
                    <button
                      type="button"
                      className={
                        isFavorite ? 'job-table-fav-btn is-favorite' : 'job-table-fav-btn'
                      }
                      aria-pressed={isFavorite}
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleFavorite(row.id);
                      }}
                    >
                      {isFavorite ? '已收藏' : '收藏'}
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
                            onClick={(event) => event.stopPropagation()}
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
                            onClick={(event) => event.stopPropagation()}
                          >
                            公告
                          </a>
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
