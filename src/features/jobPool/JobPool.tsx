import { useEffect, useMemo, useState } from 'react';
import type { Job, JobCatalogResponse } from '@/types';
import { fetchJobs } from '@/lib/api';
import { JobDrawer } from './JobDrawer';
import { JobFilterBar } from './JobFilterBar';
import { JobTable } from './JobTable';
import {
  buildJobRow,
  buildJobTableStats,
  paginateRows,
  PAGE_SIZE,
} from './jobTableModel';
import { buildFilterOptions, EMPTY_FILTER, filterJobs, type JobFilterState } from './filters';

interface JobPoolProps {
  onGuestEnter: () => void;
  onLaunchCluster: (jobId: string) => void;
}

export function JobPool({ onGuestEnter, onLaunchCluster }: JobPoolProps) {
  const [filter, setFilter] = useState<JobFilterState>(EMPTY_FILTER);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // S24 前端纯分页：纯内存状态，不触网、不伪造服务端总数
  const [page, setPage] = useState(1);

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

  // 筛选契约不变；任何筛选/重置变化都把分页拨回第 1 页（纯内存，不触网、不改变页面 scrollY）
  const handleFilterChange = (next: JobFilterState) => {
    setFilter(next);
    setPage(1);
  };
  const handleReset = () => {
    setFilter(EMPTY_FILTER);
    setPage(1);
  };
  const handleSelect = (jobId: string) => {
    const target = jobs.find((job) => job.id === jobId);
    if (target) setSelectedJob(target);
  };

  return (
    <section className="job-pool">
      <div className="job-pool-head">
        <h2>岗位池</h2>
        <p>五维本地筛选：关键词 / 城市 / 学历 / 方向 / 校招类型</p>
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
            <strong>远程校招源暂不可用</strong>
            <span>当前展示本地虚构快照岗位，远程服务恢复后将自动重新聚合。</span>
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <>
            <JobTable rows={pageView.items} onSelect={handleSelect} />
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
