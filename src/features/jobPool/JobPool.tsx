import { useEffect, useMemo, useRef, useState } from 'react';
import type { Job, JobCatalogResponse, JobStatsResponse } from '@/types';
import { fetchJobStats, fetchJobs } from '@/lib/api';
import { JobDrawer } from './JobDrawer';
import { JobFilterBar } from './JobFilterBar';
import { JobStatsPanel } from './JobStatsPanel';
import { JobRecommendRails } from './JobRecommendRails';
import { JobTable } from './JobTable';
import {
  buildCompareMatrix,
  buildJobRow,
  canCompare,
  COMPARE_MAX,
  COMPARE_MIN,
  paginateRows,
  parsePageJump,
  shouldShowBackToTop,
  toggleCompareSelection,
  toggleFavoriteId,
  PAGE_SIZE,
} from './jobTableModel';
import type { JobTableRow } from './jobTableModel';
import {
  buildPoolEmptyMessage,
  buildPoolFilterOptions,
  DEFAULT_POOL_FILTER,
  filterPoolJobs,
  migratePoolFilter,
  type PoolFilterState,
} from './jobPoolFilter';
import { sortJobs } from './jobSort';
import { buildGeneralRecommendations } from './jobRecommend';

interface JobPoolProps {
  onLaunchCluster: (jobId: string) => void;
}

/**
 * S40 收藏的「会话内保持」：模块级内存即可跨 Tab 卸载/重挂保留（切到别的模块再回来，收藏仍在），
 * 且不新增任何存储键；整页刷新即重置，与「会话内」语义一致。
 */
let sessionFavoriteIds: string[] = [];

/**
 * S40 筛选条件会话保持：任务书允许的唯一存储例外——仅筛选条件使用 sessionStorage，
 * 单键 + try/catch；隐私模式或配额受限时静默降级为「仅当前视图生效」。
 * S57：结构升级为八维模型，读取时经 migratePoolFilter 容错迁移旧五维键。
 */
const FILTER_STORAGE_KEY = 'evidpath.jobPool.filter';

function readSessionFilter(): PoolFilterState {
  try {
    const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
    return raw ? migratePoolFilter(JSON.parse(raw)) : { ...DEFAULT_POOL_FILTER };
  } catch {
    return { ...DEFAULT_POOL_FILTER };
  }
}

function writeSessionFilter(next: PoolFilterState): void {
  try {
    window.sessionStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存储不可用不影响筛选本身：当前视图内的筛选照常生效
  }
}

interface CompareStripProps {
  rows: JobTableRow[];
  onClose: () => void;
  onSelect: (jobId: string) => void;
  onRemove: (jobId: string) => void;
}

/**
 * S40 就地字段对照：只用岗位目录真实字段并排展示已选岗位（不重新打分、不新增接口）。
 * 与 S18 对比决策台的引擎评分矩阵互补：这里解决「先快速看几眼」，不替代深评。
 */
function CompareStrip({ rows, onClose, onSelect, onRemove }: CompareStripProps) {
  const fields = buildCompareMatrix(rows);

  return (
    <section className="job-compare-panel" aria-label="已选岗位字段对照">
      <div className="job-compare-panel-head">
        <h3 className="job-compare-panel-title">已选岗位对照 · 共 {rows.length} 个</h3>
        <button
          type="button"
          className="job-compare-panel-close"
          onClick={onClose}
          aria-label="关闭岗位对照"
        >
          ×
        </button>
      </div>

      {rows.length < COMPARE_MIN ? (
        <p className="job-compare-panel-note">
          至少选择 {COMPARE_MIN} 个岗位才能并排对照，请回到列表继续勾选。
        </p>
      ) : (
        <div className="job-compare-scroll">
          <table className="job-compare-table">
            <thead>
              <tr>
                <th scope="col">字段</th>
                {rows.map((row) => (
                  <th scope="col" key={row.id}>
                    {row.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fields.map((field) => (
                <tr key={field.label}>
                  <th scope="row">{field.label}</th>
                  {field.values.map((value, index) => (
                    <td key={`${field.label}-${rows[index].id}`}>{value}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row">操作</th>
                {rows.map((row) => (
                  <td key={`${row.id}-ops`}>
                    <div className="job-compare-cell-actions">
                      <button
                        type="button"
                        className="job-table-detail-btn"
                        onClick={() => onSelect(row.id)}
                      >
                        详情
                      </button>
                      <button
                        type="button"
                        className="job-table-detail-btn"
                        onClick={() => onRemove(row.id)}
                      >
                        移出
                      </button>
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <p className="job-compare-panel-footnote">
        对照只用岗位目录里的真实字段，不重新打分；需要评分证据矩阵时到「对比决策」模块。
      </p>
    </section>
  );
}

/** S57 页码跳转：只接受 1..总页数，非法输入回退显示当前页，不产生越界切片。 */
function PageJumpInput({
  totalPages,
  currentPage,
  onJump,
}: {
  totalPages: number;
  currentPage: number;
  onJump: (page: number) => void;
}) {
  const [value, setValue] = useState('');
  const commit = () => {
    const target = parsePageJump(value, totalPages);
    if (target !== null) {
      onJump(target);
      setValue('');
    } else {
      setValue(String(currentPage));
    }
  };
  return (
    <form
      className="s57-page-jump"
      onSubmit={(event) => {
        event.preventDefault();
        commit();
      }}
    >
      <label htmlFor="s57-page-jump-input">跳转</label>
      <input
        id="s57-page-jump-input"
        className="s57-page-jump-input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={value}
        placeholder={String(currentPage)}
        aria-label={`跳转到指定页码，1 到 ${totalPages}`}
        onChange={(event) => setValue(event.target.value.replace(/[^\d]/g, ''))}
      />
      <span className="s57-page-jump-total">/ {totalPages} 页</span>
      <button type="submit" className="job-pager-btn">
        前往
      </button>
    </form>
  );
}

export function JobPool({ onLaunchCluster }: JobPoolProps) {
  const [filter, setFilter] = useState<PoolFilterState>(readSessionFilter);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  // S56 统计口径独立取数：官方统计失败不影响岗位列表，统计卡回落为「—」
  const [jobStats, setJobStats] = useState<JobStatsResponse | null>(null);
  // S57：统计接口失败显式标记，四卡显「—」并提供重试，不用 0 冒充
  const [statsFailed, setStatsFailed] = useState(false);
  const [statsReloadTick, setStatsReloadTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // S24 前端纯分页：纯内存状态，不触网、不伪造服务端总数
  const [page, setPage] = useState(1);
  // S40 交互效率：对比多选、收藏（会话内保持）、就地字段对照
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<string[]>(sessionFavoriteIds);
  const [compareOpen, setCompareOpen] = useState(false);
  // 「回到顶部」的滚动锚点：只滚页面，不动任何业务状态
  const poolRef = useRef<HTMLElement>(null);

  // S16：挂载时拉聚合目录替代静态 import；远程故障由后端收敛为 degraded 信封，此处不白屏
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchJobs()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response);
        setJobs(response.items);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '岗位目录加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // 统计口径与目录并列取数：统计失败只让四卡回落为「—」并展示重试，不影响岗位浏览
  useEffect(() => {
    let cancelled = false;
    fetchJobStats()
      .then((response) => {
        if (cancelled) return;
        setJobStats(response);
        setStatsFailed(false);
      })
      .catch(() => {
        if (!cancelled) {
          setJobStats(null);
          setStatsFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick, statsReloadTick]);

  const options = useMemo(() => buildPoolFilterOptions(jobs), [jobs]);
  const filteredJobs = useMemo(() => filterPoolJobs(jobs, filter), [jobs, filter]);
  // 排序在筛选之后、分页之前；sortJobs 返回新数组，不污染筛选结果
  const sortedJobs = useMemo(() => sortJobs(filteredJobs, filter.sort), [filteredJobs, filter.sort]);
  // S57 通用推荐：只吃全量 jobs，与档案方向无关
  const recommendations = useMemo(() => buildGeneralRecommendations(jobs), [jobs]);
  const rows = useMemo(() => sortedJobs.map(buildJobRow), [sortedJobs]);
  const pageView = useMemo(() => paginateRows(rows, page, PAGE_SIZE), [rows, page]);
  const emptyMessage = useMemo(() => buildPoolEmptyMessage(filter), [filter]);
  const degraded = catalog?.degraded === true;

  // S40：对照只取当前筛选结果里仍可见的已选岗位，列顺序跟随列表顺序
  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.includes(row.id)),
    [rows, selectedIds],
  );
  const compareReady = canCompare(selectedRows.map((row) => row.id));
  const compareFull = selectedIds.length >= COMPARE_MAX;

  // 筛选契约不变；任何筛选/排序变化都把分页拨回第 1 页（纯内存，不触网、不调用 scrollTo，
  // 配合选择器绝对定位浮层与舞台 min-height，页面 scrollY 保持不变）
  const handleFilterChange = (next: PoolFilterState) => {
    setFilter(next);
    setPage(1);
    writeSessionFilter(next);
  };
  const handleReset = () => {
    const next = { ...DEFAULT_POOL_FILTER };
    setFilter(next);
    setPage(1);
    writeSessionFilter(next);
  };
  // 空态出口：清空全部条件，仅保留「大专/本科可投」口径，排序沿用当前选择
  const handleBachelorOnly = () => {
    const next: PoolFilterState = { ...DEFAULT_POOL_FILTER, sort: filter.sort, bachelorOnly: true };
    setFilter(next);
    setPage(1);
    writeSessionFilter(next);
  };
  const handleJumpPage = (target: number) => {
    setPage(target);
  };
  const handleSelect = (jobId: string) => {
    const target = jobs.find((job) => job.id === jobId);
    if (target) setSelectedJob(target);
  };
  // D1 隔离沿用 S18 口径：远程岗不进对比引擎，选择集合永不收录远程 id
  const handleToggleSelect = (jobId: string) => {
    const target = jobs.find((job) => job.id === jobId);
    if (!target || target.origin?.kind === 'remote') return;
    setSelectedIds((prev) => toggleCompareSelection(prev, jobId, COMPARE_MAX));
  };
  const handleClearSelection = () => {
    setSelectedIds([]);
    setCompareOpen(false);
  };
  const handleToggleFavorite = (jobId: string) => {
    setFavorites((prev) => {
      const next = toggleFavoriteId(prev, jobId);
      sessionFavoriteIds = next;
      return next;
    });
  };
  const handleBackToTop = () => {
    // 与投递看板同一范式：只做页面滚动，不改变筛选项、分页与滚动位置契约
    poolRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="job-pool" ref={poolRef}>
      <div className="job-pool-head">
        <h2>岗位池</h2>
        <p>按关键词、城市（可多选）、学历、招聘类型、方向、行业、企业性质、届别与外链多维筛选，并支持四种排序。</p>
        {catalog?.catalogMode === 'feishu_snapshot' && (
          <p>
            来源：27届网申汇总表 · {catalog.sources.find((source) => source.kind === 'remote')?.count ?? 0} 条真实招聘记录（校招与实习）
            {catalog.snapshotAt && ` · 同步于 ${new Date(catalog.snapshotAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`}
            。一条招聘公告可能包含多个职位；投递状态以招聘方页面为准。
          </p>
        )}
      </div>

      {/* S57 统计四卡：官方公司/岗位 + 实测 27 届/本科可投，口径可展开、失败可重试 */}
      <JobStatsPanel
        stats={jobStats}
        failed={statsFailed}
        onRetry={() => setStatsReloadTick((tick) => tick + 1)}
      />

      <JobFilterBar
        filter={filter}
        options={options}
        resultCount={rows.length}
        onChange={handleFilterChange}
        onReset={handleReset}
      />

      {/* S57 通用推荐：筛选条下方、列表上方；只依赖全量岗位，与档案方向无关 */}
      {!loading && !error && jobs.length > 0 && (
        <JobRecommendRails model={recommendations} onSelect={handleSelect} />
      )}

      {/* min-height 占位：结果为空/加载/报错时容器高度不塌陷，避免页面滚动跳动 */}
      <div className="job-table-stage">
        {loading && (
          <div className="catalog-banner catalog-banner-loading" role="status">
            正在加载 27 届网申汇总表岗位快照…
          </div>
        )}

        {!loading && error && (
          <div className="catalog-banner catalog-banner-error" role="alert">
            <strong>岗位目录加载失败</strong>
            <span>{error}</span>
            <button
              type="button"
              className="filter-reset"
              onClick={() => setReloadTick((tick) => tick + 1)}
            >
              重新加载
            </button>
          </div>
        )}

        {!loading && !error && degraded && (
          <div className="catalog-banner catalog-banner-warn" role="status">
            <strong>招聘快照暂不可用</strong>
            <span>
              {jobs.length > 0
                ? '当前展示上次成功读取的真实岗位快照。'
                : '真实招聘记录暂未加载，请稍后重试。'}
            </span>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <>
            {/* S40 对比选择条：只在有勾选时出现，选中数实时播报 */}
            {selectedIds.length > 0 && (
              <div className="job-compare-bar" role="group" aria-label="岗位对比选择">
                <span className="job-compare-count" aria-live="polite">
                  已选 <b>{selectedIds.length}</b> / {COMPARE_MAX} 个岗位（至少 {COMPARE_MIN} 个可对比）
                </span>
                <div className="job-compare-actions">
                  <button
                    type="button"
                    className="cluster-btn cluster-btn-primary"
                    disabled={!compareReady}
                    onClick={() => setCompareOpen(true)}
                  >
                    对比选中岗位
                  </button>
                  <button
                    type="button"
                    className="cluster-btn cluster-btn-secondary"
                    onClick={handleClearSelection}
                  >
                    清空选择
                  </button>
                </div>
              </div>
            )}

            <JobTable
              rows={pageView.items}
              onSelect={handleSelect}
              selectedIds={selectedIds}
              onToggleSelect={handleToggleSelect}
              compareFull={compareFull}
              favoriteIds={favorites}
              onToggleFavorite={handleToggleFavorite}
            />

            <nav className="job-pager" aria-label="岗位池分页">
              <span className="job-pager-info">
                第 {pageView.page} / {pageView.totalPages} 页 · 共 {pageView.total.toLocaleString('zh-CN')} 条
              </span>
              <div className="job-pager-controls">
                <PageJumpInput
                  totalPages={pageView.totalPages}
                  currentPage={pageView.page}
                  onJump={handleJumpPage}
                />
                <button
                  type="button"
                  className="job-pager-btn"
                  onClick={() => setPage(pageView.page - 1)}
                  disabled={pageView.page <= 1}
                >
                  上一页
                </button>
                <button
                  type="button"
                  className="job-pager-btn"
                  onClick={() => setPage(pageView.page + 1)}
                  disabled={pageView.page >= pageView.totalPages}
                >
                  下一页
                </button>
              </div>
            </nav>

            {/* S40：当前页超过 10 行才出现「回到顶部」，短列表不出现多余控件 */}
            {shouldShowBackToTop(pageView.items.length) && (
              <div className="job-back-top-row">
                <button type="button" className="job-back-top-btn" onClick={handleBackToTop}>
                  回到顶部
                </button>
              </div>
            )}

            {compareOpen && (
              <CompareStrip
                rows={selectedRows}
                onClose={() => setCompareOpen(false)}
                onSelect={handleSelect}
                onRemove={handleToggleSelect}
              />
            )}
          </>
        )}

        {!loading && !error && rows.length === 0 && (
          <div className="job-empty s57-empty" role="status">
            <p className="job-empty-title">{emptyMessage.title}</p>
            <p className="job-empty-desc">{emptyMessage.description}</p>
            <div className="s57-empty-actions">
              <button type="button" className="filter-reset" onClick={handleReset}>
                清除全部条件
              </button>
              <button type="button" className="s57-empty-bachelor" onClick={handleBachelorOnly}>
                只看本科可投
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 就地展开的详情抽屉：fixed 覆盖层，不改变页面布局与滚动条，杜绝跳动 */}
      {selectedJob && (
        <JobDrawer
          job={selectedJob}
          onClose={() => setSelectedJob(null)}
          onLaunchCluster={onLaunchCluster}
        />
      )}
    </section>
  );
}
