// S59 投递追踪：一条投递一个条目 + 状态筛选 + 关键词搜索 + 折叠复盘区。
// 职责边界：追踪页=做事（该动哪一步、走到哪一步）；四张指标与待办预览留在首页，本页不重复渲染。
// 纪律：
// 1. 取数只用 src/lib/api.ts 既有封装：applications 主链失败只影响列表；overview 仅在展开复盘区时按需请求。
// 2. 排序 / 筛选 / 关键词 / 计数全部走 trackingModel 纯函数，本组件只做取数注入、内存态与渲染。
// 3. 写操作后刷新 applications；复盘区已展开时才静默刷新 overview，未展开不产生任何概览请求。
// 4. S56 去 demo 化延续：没有任何数据重置入口与文案。
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { ApplicationStatus, ApplicationView, DashboardOverview } from '@/types';
import type { TabKey } from '@/app/navConfig';
import {
  ApiError,
  deleteApplicationRecord,
  fetchApplications,
  fetchDashboardOverview,
  patchApplicationStatus,
} from '@/lib/api';
import { TrackingEntryCard } from './ApplicationCard';
import {
  TRACKING_FILTERS,
  buildTrackingEntries,
  countTrackingEntries,
  filterTrackingEntries,
  sortTrackingEntries,
  type TrackingEntry,
  type TrackingFilterKey,
} from './trackingModel';
import { openAuthOverlay, useAuthSnapshot } from '@/features/auth/authStore';
import { needsLoginGate } from '@/features/auth/authModel';

// 折叠复盘区按需懒加载：三个只读面板随独立分包载入，不增加首屏包体
const ReviewFold = lazy(() =>
  import('./ReviewFold').then((module) => ({ default: module.ReviewFold })),
);

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : err instanceof Error ? err.message : fallback;
}

interface ApplicationBoardProps {
  /** 外壳透传的既有导航：新建投递与空态主按钮都落到岗位池，不自建路由 */
  onNavigate: (tab: TabKey) => void;
  /** 首页指标卡/待办溢出带来的初始筛选；仅作为挂载初值，之后由本页内存态接管 */
  initialFilter?: TrackingFilterKey | null;
}

export function ApplicationBoard({ onNavigate, initialFilter = null }: ApplicationBoardProps) {
  const [items, setItems] = useState<ApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<TrackingFilterKey>(initialFilter ?? 'all');
  const [keyword, setKeyword] = useState('');
  // 复盘区四态独立：未展开时不请求 overview，展开后才进入加载/错误/内容
  const [reviewOpen, setReviewOpen] = useState(false);
  const [overviewRequested, setOverviewRequested] = useState(false);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  // S54：账号模式下个人投递需要登录；未登录时不再回落共享内存投递数据
  const auth = useAuthSnapshot();
  // S62：会话失效（401）同样命中登录引导，登录成功后本页自动重取原数据
  const needsLogin = needsLoginGate(auth);

  const load = useCallback(async () => {
    try {
      const body = await fetchApplications();
      setItems(body.items);
      setError(null);
    } catch (err: unknown) {
      setError(errorMessage(err, '投递记录加载失败'));
    } finally {
      setLoading(false);
    }
  }, []);

  // initial=true 用于首次展开复盘与手动重试（展示占位）；写后静默刷新传 false，避免占位闪烁
  const loadOverview = useCallback(async (initial: boolean) => {
    if (initial) setOverviewLoading(true);
    setOverviewError(null);
    try {
      const body = await fetchDashboardOverview();
      setOverview(body.item);
    } catch (err: unknown) {
      setOverview(null);
      setOverviewError(errorMessage(err, '复盘分析数据加载失败'));
    } finally {
      if (initial) setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    // 认证状态未探测完成前不发私有请求；未登录时展示登录引导而不是 401 错误
    if (!auth.ready) return;
    if (needsLogin) {
      setLoading(false);
      return;
    }
    // 首屏只取投递记录；复盘区 overview 延迟到用户展开时再请求
    // 从登录引导切回已登录（含会话失效后重新登录）时先回到加载态，避免闪现空列表
    setLoading(true);
    void load();
  }, [auth.ready, needsLogin, load]);

  const entries = useMemo(() => sortTrackingEntries(buildTrackingEntries(items)), [items]);
  const counts = useMemo(() => countTrackingEntries(entries), [entries]);
  const visible = useMemo(
    () => filterTrackingEntries(entries, filter, keyword),
    [entries, filter, keyword],
  );

  async function runAction(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await load();
      // 复盘区已展开才静默刷新概览；未展开时保持零概览请求
      if (overviewRequested) void loadOverview(false);
    } catch (err: unknown) {
      setActionError(errorMessage(err, '操作失败'));
    } finally {
      setBusy(false);
    }
  }

  function handleAdvance(entry: TrackingEntry) {
    if (!entry.nextStatus) return;
    const target = entry.nextStatus;
    void runAction(() => patchApplicationStatus(entry.id, target));
  }

  function handleTransition(entry: TrackingEntry, status: ApplicationStatus) {
    void runAction(() => patchApplicationStatus(entry.id, status));
  }

  function handleDelete(entry: TrackingEntry) {
    if (!window.confirm(`确认删除投递记录 ${entry.id}（${entry.title ?? entry.jobId}）？`)) return;
    void runAction(() => deleteApplicationRecord(entry.id));
  }

  function handleToggleReview() {
    const nextOpen = !reviewOpen;
    setReviewOpen(nextOpen);
    if (nextOpen && !overviewRequested) {
      setOverviewRequested(true);
      void loadOverview(true);
    }
  }

  function handleClearFilters() {
    setFilter('all');
    setKeyword('');
  }

  if (needsLogin) {
    return (
      <section className="application-board track-page">
        <div className="board-head">
          <div>
            <h2>投递追踪</h2>
            <p>投递记录保存在你的账号中，登录同一账号可在其它设备继续推进。</p>
          </div>
        </div>
        <div className="dashboard-empty auth-required-card" role="status">
          <p className="auth-required-title">登录后查看个人投递</p>
          <p className="auth-required-text">
            投递记录按账号隔离保存；岗位浏览与本机简历解析无需登录。
          </p>
          <button
            type="button"
            className="cluster-btn cluster-btn-primary"
            onClick={() => openAuthOverlay('login')}
          >
            登录 / 注册
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="application-board track-page">
      <div className="board-head">
        <div>
          <h2>投递追踪</h2>
          <p>
            {auth.enabled
              ? '一条投递一个条目：先看该动哪一步，再看走到哪一步。'
              : '一条投递一个条目：先看该动哪一步，再看走到哪一步；本机模式服务重启后清空。'}
          </p>
        </div>
        <div className="board-head-right">
          <span className="board-count">
            共 <strong>{items.length}</strong> 条
          </span>
          <button
            type="button"
            className="cluster-btn cluster-btn-primary"
            onClick={() => onNavigate('jobs')}
          >
            新建投递
          </button>
        </div>
      </div>

      {actionError && (
        <div className="board-alert" role="alert">
          {actionError}
        </div>
      )}

      {items.length > 0 && (
        <div className="track-toolbar">
          <div className="track-filters" role="group" aria-label="按状态筛选投递">
            {TRACKING_FILTERS.map((option) => (
              <button
                key={option.key}
                type="button"
                title={option.hint}
                aria-pressed={filter === option.key}
                className={filter === option.key ? 'track-filter-chip is-active' : 'track-filter-chip'}
                onClick={() => setFilter(option.key)}
              >
                {option.label}
                <span className="track-filter-count">{counts[option.key]}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            className="track-search"
            value={keyword}
            placeholder="搜索公司 / 岗位"
            aria-label="搜索公司或岗位"
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
      )}

      {/* min-height 560px 锁定（沿用 .track-table-body）：加载/流转/展开前后盒高不塌陷 */}
      <div className="track-table-body">
        {loading ? (
          <div className="cluster-panel-placeholder drawer-status" role="status">
            正在载入投递记录…
          </div>
        ) : error ? (
          <div className="dashboard-error-block" role="alert">
            <div className="drawer-status drawer-status-error">{error}</div>
            <button
              type="button"
              className="cluster-btn cluster-btn-secondary dashboard-retry-btn"
              onClick={() => void load()}
            >
              重新加载
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="dashboard-empty track-empty" role="status">
            <p className="dashboard-empty-text">
              还没有投递记录。到岗位池挑一个岗位，点「加入投递追踪」就会出现在这里。
            </p>
            <button
              type="button"
              className="cluster-btn cluster-btn-primary dashboard-empty-cta"
              onClick={() => onNavigate('jobs')}
            >
              去岗位池找岗位
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="dashboard-empty track-empty" role="status">
            <p className="dashboard-empty-text">
              当前筛选下没有投递记录。试着放宽筛选条件，或换一个公司 / 岗位关键词。
            </p>
            <button
              type="button"
              className="filter-reset dashboard-empty-cta"
              onClick={handleClearFilters}
            >
              清除筛选
            </button>
          </div>
        ) : (
          <ul className="track-list">
            {visible.map((entry) => (
              <li key={entry.id} className="track-list-item">
                <TrackingEntryCard
                  entry={entry}
                  busy={busy}
                  onAdvance={handleAdvance}
                  onTransition={handleTransition}
                  onDelete={handleDelete}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 折叠复盘区：默认收起，展开时才请求并渲染三个既有只读面板 */}
      <section className="track-review-fold" aria-labelledby="track-review-title">
        <button
          type="button"
          className="track-review-head"
          aria-expanded={reviewOpen}
          onClick={handleToggleReview}
        >
          <span className="track-review-title" id="track-review-title">
            复盘分析（投递漏斗 / 分数与档位分布 / 能力缺口）
          </span>
          <span className={reviewOpen ? 'evidence-caret evidence-caret-open' : 'evidence-caret'}>▾</span>
        </button>
        {reviewOpen && (
          <>
            {overviewLoading && !overview ? (
              <div className="cluster-panel-placeholder drawer-status" role="status">
                正在聚合复盘分析数据…
              </div>
            ) : overviewError && !overview ? (
              <div className="dashboard-error-block" role="alert">
                <div className="drawer-status drawer-status-error">{overviewError}</div>
                <button
                  type="button"
                  className="cluster-btn cluster-btn-secondary dashboard-retry-btn"
                  onClick={() => void loadOverview(true)}
                >
                  重新加载
                </button>
              </div>
            ) : (
              overview && (
                <>
                  {overview.overallDegraded && (
                    <div className="degraded-banner" role="status">
                      当前为离线快照：未接入外部模型，复盘数字由确定性规则与预置证据聚合生成，口径仍可完整追溯。
                    </div>
                  )}
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">正在载入复盘分析面板…</div>
                    }
                  >
                    <ReviewFold overview={overview} />
                  </Suspense>
                </>
              )
            )}
          </>
        )}
      </section>
    </section>
  );
}
