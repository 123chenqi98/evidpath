// S19 投递追踪整合容器：KPI 条 / 行内可写待办 / 全部投递七态表格 / 行内时间线 / 折叠复盘区。
// 纪律：
// 1. 双取数解耦：applications 可写主链失败仅影响记录表格；overview 失败只让 KPI/待办/复盘区内联降级，
//    记录表格与全部写操作仍可用。overview 不新增任何存储，失败可独立重试。
// 2. 所有请求只走 src/lib/api.ts 既有封装，本目录不出现直接 fetch；写后刷新 applications，并静默刷新 overview。
// 3. 保留 reset/scrollSignal/actionError 既有范式；游客滚动信号、409 错误横幅、window.confirm 删除口径不变。
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApplicationStatus, ApplicationView, DashboardOverview } from '@/types';
import { DEMO_APPLICATION_RETENTION } from '@/features/account/accountModel';
import {
  ApiError,
  deleteApplicationRecord,
  fetchApplications,
  fetchDashboardOverview,
  patchApplicationStatus,
  resetDemoData,
} from '@/lib/api';
import { ApplicationRow, TodoActionCell } from './ApplicationCard';
import { nextPrimaryStatus } from './transitions';
import { buildTrackingKpi } from './trackingModel';
import { openAuthOverlay, useAuthSnapshot } from '@/features/auth/authStore';

// 折叠复盘区按需懒加载：三个只读面板随独立分包载入，不增加首屏包体
const ReviewFold = lazy(() =>
  import('./ReviewFold').then((module) => ({ default: module.ReviewFold })),
);

interface ApplicationBoardProps {
  /** 游客模式触发时传入的时间戳信号：变化后平滑滚动到追踪页入口，不跳页面 */
  scrollSignal?: number;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : err instanceof Error ? err.message : fallback;
}

export function ApplicationBoard({ scrollSignal }: ApplicationBoardProps) {
  const [items, setItems] = useState<ApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const boardRef = useRef<HTMLElement>(null);
  // S54：账号模式下个人投递需要登录；游客不再回落共享演示投递数据
  const auth = useAuthSnapshot();
  const needsLogin = auth.ready && auth.enabled && !auth.user;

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

  // initial=true 用于首屏与手动重试（展示占位）；写后静默刷新传 false，避免占位闪烁与盒高跳动
  const loadOverview = useCallback(async (initial: boolean) => {
    if (initial) setOverviewLoading(true);
    setOverviewError(null);
    try {
      const body = await fetchDashboardOverview();
      setOverview(body.item);
    } catch (err: unknown) {
      setOverview(null);
      setOverviewError(errorMessage(err, '求职概览数据加载失败'));
    } finally {
      if (initial) setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    // 认证状态未探测完成前不发私有请求；未登录时展示登录引导而不是 401 错误
    if (!auth.ready) return;
    if (needsLogin) {
      setLoading(false);
      setOverviewLoading(false);
      return;
    }
    void load();
    void loadOverview(true);
  }, [auth.ready, needsLogin, load, loadOverview]);

  // 游客入口滚动：同页平滑滚动，无路由跳转、无全屏刷新
  useEffect(() => {
    if (scrollSignal === undefined) return;
    boardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollSignal]);

  // 待办行用 applicationId 关联完整记录后再调 patch；overview 未到达或记录缺失时不渲染伪按钮
  const itemById = useMemo(() => {
    const map = new Map<string, ApplicationView>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  async function runAction(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await load();
      // 概览静默刷新：失败只让概览区块内联降级，不影响写操作主链
      void loadOverview(false);
    } catch (err: unknown) {
      setActionError(errorMessage(err, '操作失败'));
    } finally {
      setBusy(false);
    }
  }

  function handleAdvance(item: ApplicationView) {
    const target = nextPrimaryStatus(item.status);
    if (!target) return;
    void runAction(() => patchApplicationStatus(item.id, target));
  }

  function handleTransition(item: ApplicationView, status: ApplicationStatus) {
    void runAction(() => patchApplicationStatus(item.id, status));
  }

  function handleDelete(item: ApplicationView) {
    if (!window.confirm(`确认删除投递记录 ${item.id}（${item.job.title ?? item.jobId}）？`)) return;
    void runAction(() => deleteApplicationRecord(item.id));
  }

  async function handleReset() {
    // 账号模式服务端固定 403，这里直接隐藏按钮；保留防御避免误触
    if (auth.enabled) return;
    if (!window.confirm('一键重置将把全部投递记录恢复为虚构演示种子数据，确认继续？')) return;
    setBusy(true);
    setActionError(null);
    try {
      await resetDemoData();
      await load(); // 原地刷新：列表区 min-height 锁定，重置前后零滚动跳动
      void loadOverview(false);
    } catch (err: unknown) {
      setActionError(errorMessage(err, '重置失败'));
    } finally {
      setBusy(false);
    }
  }

  const kpis = overview ? buildTrackingKpi(overview) : [];

  if (needsLogin) {
    return (
      <section className="application-board track-page" ref={boardRef}>
        <div className="board-head">
          <div>
            <h2>投递追踪</h2>
            <p>投递记录保存在你的账号中，登录同一账号可在其它设备继续推进。</p>
          </div>
        </div>
        <div className="dashboard-empty auth-required-card" role="status">
          <p className="auth-required-title">登录后查看个人投递</p>
          <p className="auth-required-text">
            账号模式下不展示共享演示投递；游客仍可浏览公共岗位、在本机解析简历。
          </p>
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary"
            onClick={() => openAuthOverlay('login')}
          >
            登录 / 注册
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="application-board track-page" ref={boardRef}>
      <div className="board-head">
        <div>
          <h2>投递追踪</h2>
          <p>{auth.enabled ? '投递记录按账号保存，创建时会快照当时的默认简历版本。' : DEMO_APPLICATION_RETENTION}</p>
        </div>
        <div className="board-head-right">
          <span className="board-count">共 {items.length} 条</span>
          {!auth.enabled && (
            <button type="button" className="board-reset-btn" disabled={busy} onClick={handleReset}>
              一键重置演示数据
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="board-alert" role="alert">
          {actionError}
        </div>
      )}

      {/* 区块 1：KPI 条（overview 真实字段，零值兜底、无 NaN） */}
      <section className="dashboard-panel" aria-labelledby="track-kpi-title">
        <div className="dashboard-panel-head">
          <div>
            <h3 id="track-kpi-title" className="dashboard-panel-title">
              关键指标
            </h3>
            <p className="dashboard-panel-source">
              数据来源：GET /api/dashboard/overview 真实字段；仅展示当前快照，零值兜底不伪造趋势
            </p>
          </div>
        </div>
        {overviewLoading && !overview ? (
          <div className="cluster-panel-placeholder drawer-status" role="status">
            正在聚合关键指标…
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
                  当前为离线快照：未接入外部模型，指标由确定性规则与预置证据聚合生成，数字口径仍可完整追溯。
                </div>
              )}
              <div className="track-kpi-grid">
                {kpis.map((kpi) => (
                  <div key={kpi.key} className="dashboard-stat-card">
                    <span className="dashboard-stat-num">{kpi.value}</span>
                    <span className="dashboard-stat-label">{kpi.label}</span>
                    <span className="track-kpi-hint">{kpi.hint}</span>
                  </div>
                ))}
              </div>
            </>
          )
        )}
      </section>

      {/* 区块 2：行内待办（可写，overview.todos 驱动，关联完整记录后直接调 patch，不再跳页） */}
      <section className="dashboard-panel" aria-labelledby="track-todo-title">
        <div className="dashboard-panel-head">
          <div>
            <h3 id="track-todo-title" className="dashboard-panel-title">
              待推进待办（可就地处理）
            </h3>
            <p className="dashboard-panel-source">
              数据来源：overview.todos 非终态记录 + 状态机 nextStatuses；主推进与关闭/拒绝直接写入，无需跳页
            </p>
          </div>
        </div>
        {overviewLoading && !overview ? (
          <div className="cluster-panel-placeholder drawer-status" role="status">
            正在拉取待办清单…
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
        ) : overview && overview.todos.length === 0 ? (
          <div className="dashboard-empty" role="status">
            暂无待推进的非终态投递记录，所有投递均已进入终态。
          </div>
        ) : (
          overview && (
            <div className="dashboard-table-wrap track-card-wrap">
              <table className="compare-table dashboard-table track-card-table">
                <thead>
                  <tr>
                    <th scope="col" className="compare-table-index">
                      记录 ID
                    </th>
                    <th scope="col">岗位</th>
                    <th scope="col">当前态</th>
                    <th scope="col">合法下一步</th>
                    <th scope="col">备注</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.todos.map((todo) => {
                    const linked = itemById.get(todo.applicationId);
                    return (
                      <tr key={todo.applicationId} className="track-row">
                        <th scope="row" className="dashboard-cell-token track-cell-id" data-label="记录 ID">
                          {todo.applicationId}
                        </th>
                        <td data-label="岗位">
                          <div className="track-cell-job">
                            <span className="dashboard-todo-title">{todo.title ?? todo.jobId}</span>
                            <span className="compare-table-sub dashboard-cell-token">{todo.jobId}</span>
                          </div>
                        </td>
                        <td data-label="当前态">
                          <span className="verdict-pill verdict-partial">{todo.status}</span>
                        </td>
                        <td className="dashboard-cell-next" data-label="合法下一步">
                          {todo.nextStatuses.length === 0 ? (
                            <span className="compare-cell-empty">无</span>
                          ) : (
                            todo.nextStatuses.map((next) => (
                              <span key={next} className="dashboard-next-tag">
                                {next}
                              </span>
                            ))
                          )}
                        </td>
                        <td className="dashboard-cell-note" data-label="备注">
                          {todo.note || <span className="compare-cell-empty">—</span>}
                        </td>
                        <td data-label="操作">
                          {linked ? (
                            <TodoActionCell
                              item={linked}
                              busy={busy}
                              onAdvance={handleAdvance}
                              onTransition={handleTransition}
                            />
                          ) : (
                            <span className="compare-cell-empty">记录加载中，暂不可操作</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      {/* 区块 3 + 4：全部投递七态表格（替代 kanban）与行内时间线展开 */}
      <section className="dashboard-panel" aria-labelledby="track-table-title">
        <div className="dashboard-panel-head">
          <div>
            <h3 id="track-table-title" className="dashboard-panel-title">
              全部投递（七态状态机）
            </h3>
            <p className="dashboard-panel-source">
              数据来源：GET /api/applications 全量记录（服务端按 updatedAt 倒序）；展开行可查看确定性推导的记录时间线
            </p>
          </div>
        </div>
        {/* min-height 560px 锁定：加载/流转/重置/展开前后盒高不塌陷，杜绝滚动跳动 */}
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
            <div className="dashboard-empty" role="status">
              暂无投递记录，可在岗位抽屉或岗位备战包中点击「加入投递看板」新建。
            </div>
          ) : (
            <div className="dashboard-table-wrap track-card-wrap">
              <table className="compare-table dashboard-table track-card-table">
                <thead>
                  <tr>
                    <th scope="col" className="compare-table-index">
                      记录 ID
                    </th>
                    <th scope="col">岗位</th>
                    <th scope="col">当前态</th>
                    <th scope="col">备注</th>
                    <th scope="col">投递时间</th>
                    <th scope="col">更新时间</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <ApplicationRow
                      key={item.id}
                      item={item}
                      busy={busy}
                      onAdvance={handleAdvance}
                      onTransition={handleTransition}
                      onDelete={handleDelete}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 区块 5：折叠复盘区（默认收起，懒加载整块复用三个既有只读面板，面板内部零改动） */}
      <section className="track-review-fold" aria-labelledby="track-review-title">
        <button
          type="button"
          className="track-review-head"
          aria-expanded={reviewOpen}
          onClick={() => setReviewOpen((open) => !open)}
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
                <Suspense
                  fallback={
                    <div className="cluster-panel-placeholder drawer-status">正在载入复盘分析面板…</div>
                  }
                >
                  <ReviewFold overview={overview} />
                </Suspense>
              )
            )}
          </>
        )}
      </section>
    </section>
  );
}
