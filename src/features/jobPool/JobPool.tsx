import { useEffect, useMemo, useRef, useState } from 'react';
import type { Job, JobCatalogResponse } from '@/types';
import { fetchJobs } from '@/lib/api';
import { JobDrawer } from './JobDrawer';
import { JobFilterBar } from './JobFilterBar';
import { JobTable } from './JobTable';
import {
  buildCompareMatrix,
  buildJobRow,
  buildJobTableStats,
  canCompare,
  COMPARE_MAX,
  COMPARE_MIN,
  normalizeFilterState,
  paginateRows,
  shouldShowBackToTop,
  toggleCompareSelection,
  toggleFavoriteId,
  PAGE_SIZE,
} from './jobTableModel';
import type { JobTableRow } from './jobTableModel';
import { buildFilterOptions, EMPTY_FILTER, filterJobs, type JobFilterState } from './filters';

interface JobPoolProps {
  onGuestEnter: () => void;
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
 */
const FILTER_STORAGE_KEY = 'evidpath.jobPool.filter';

function readSessionFilter(): JobFilterState {
  try {
    const raw = window.sessionStorage.getItem(FILTER_STORAGE_KEY);
    return raw ? normalizeFilterState(JSON.parse(raw)) : EMPTY_FILTER;
  } catch {
    return EMPTY_FILTER;
  }
}

function writeSessionFilter(next: JobFilterState): void {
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

export function JobPool({ onGuestEnter, onLaunchCluster }: JobPoolProps) {
  const [filter, setFilter] = useState<JobFilterState>(readSessionFilter);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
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

  const options = useMemo(() => buildFilterOptions(jobs), [jobs]);
  const visibleJobs = useMemo(() => filterJobs(jobs, filter), [jobs, filter]);
  // 统计条对全量聚合目录计数，不受当前筛选影响
  const stats = useMemo(() => buildJobTableStats(jobs), [jobs]);
  const rows = useMemo(() => visibleJobs.map(buildJobRow), [visibleJobs]);
  const pageView = useMemo(() => paginateRows(rows, page, PAGE_SIZE), [rows, page]);
  const degraded = catalog?.degraded === true;

  // S40：对照只取当前筛选结果里仍可见的已选岗位，列顺序跟随列表顺序
  const selectedRows = useMemo(
    () => rows.filter((row) => selectedIds.includes(row.id)),
    [rows, selectedIds],
  );
  const compareReady = canCompare(selectedRows.map((row) => row.id));
  const compareFull = selectedIds.length >= COMPARE_MAX;

  // 筛选契约不变；任何筛选/重置变化都把分页拨回第 1 页（纯内存，不触网、不改变页面 scrollY）
  const handleFilterChange = (next: JobFilterState) => {
    setFilter(next);
    setPage(1);
    writeSessionFilter(next);
  };
  const handleReset = () => {
    setFilter(EMPTY_FILTER);
    setPage(1);
    writeSessionFilter(EMPTY_FILTER);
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
        <p>按关键词、城市、学历、方向和招聘类型筛选，可单独查看校招或实习。</p>
        {catalog?.catalogMode === 'feishu_snapshot' && (
          <p>
            来源：27届网申汇总表 · {catalog.sources.find((source) => source.kind === 'remote')?.count ?? 0} 条真实招聘记录（校招与实习）
            {catalog.snapshotAt && ` · 同步于 ${new Date(catalog.snapshotAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`}
            。一条招聘公告可能包含多个职位；投递状态以招聘方页面为准。
          </p>
        )}
      </div>

      {/* 游客模式零门槛入口：纯前端会话标记，不涉及任何鉴权 */}
      <div className="guest-entry-bar">
        <div className="guest-entry-copy">
          <strong>游客模式 · 一键体验虚构候选人李明</strong>
          <span>自动准备虚构演示投递数据并引导至投递看板；演示候选人、演示档案与投递记录均为虚构示例，外部校招岗位及官方投递入口为真实信息</span>
        </div>
        <button type="button" className="guest-entry-btn" onClick={onGuestEnter}>
          游客模式 · 一键体验
        </button>
      </div>

      {/* S24 统计条：三项口径均来自 jobTableModel 纯函数，随聚合目录真实计数 */}
      <div className="job-stat-strip">
        <div className="job-stat-card">
          <span className="job-stat-value">{stats.total}</span>
          <span className="job-stat-label">收录岗位</span>
          <span className="job-stat-hint">聚合目录收录总量，不区分在招/截止</span>
        </div>
        <div className="job-stat-card">
          <span className="job-stat-value">{stats.cohort2027}</span>
          <span className="job-stat-label">27 届岗位</span>
          <span className="job-stat-hint">届别命中 2027 / 27届</span>
        </div>
        <div className="job-stat-card">
          <span className="job-stat-value">{stats.bachelorReachable}</span>
          <span className="job-stat-label">本科起可投</span>
          <span className="job-stat-hint">学历门槛 ≤ 本科（大专/本科）</span>
        </div>
      </div>

      <JobFilterBar
        filter={filter}
        options={options}
        resultCount={visibleJobs.length}
        totalCount={jobs.length}
        onChange={handleFilterChange}
        onReset={handleReset}
      />

      {/* min-height 占位：结果为空/加载/报错时容器高度不塌陷，避免页面滚动跳动 */}
      <div className="job-table-stage">
        {loading && (
          <div className="catalog-banner catalog-banner-loading" role="status">
            正在聚合本地虚构快照与远程校招岗位…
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
            <strong>远程招聘源暂不可用</strong>
            <span>{jobs.some((job) => job.origin?.kind === 'remote')
              ? '当前展示上次成功读取的真实岗位与虚构示例。'
              : '当前只展示虚构示例；真实招聘记录暂未加载。'}</span>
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
                第 {pageView.page} / {pageView.totalPages} 页 · 共 {pageView.total} 条
              </span>
              <div className="job-pager-controls">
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
          <div className="job-empty" role="status">
            <p className="job-empty-title">没有符合当前筛选条件的岗位</p>
            <p className="job-empty-desc">试试放宽条件，或清除全部筛选后重新浏览。</p>
            <button type="button" className="filter-reset" onClick={handleReset}>
              清除筛选
            </button>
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
