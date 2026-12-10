// S13 工作台首页：全站默认落地页，只读聚合 dashboard overview 与 onboarding 使命进度。
// S26 减法重构（NowClaw 高密度模块风格）：删除长文案与独立 hero，使命进度压缩为页头右侧紧凑胶囊，
// 指标四卡上移第一屏，快速开始改单行紧凑入口条，今日待办去 footnote；模型层与取数口径零改动。
// 纪律：
// 1. 取数范式对齐 Dashboard：useState/useEffect + fetchDashboardOverview，加载/错误/空态/降级四态齐备。
// 2. 聚合/映射/截断/兜底全部在 workbenchModel 纯函数，本组件只做取数注入与渲染，node 可测性不受影响。
// 3. 全程只读：不建单、不改状态、不持久化、不调写接口；所有 CTA/查看全部/去处理只经 onNavigate 深链。
import { useCallback, useEffect, useState } from 'react';
import type { TabKey } from '@/app/navConfig';
import type { DashboardOverview } from '@/types';
import { fetchDashboardOverview } from '@/lib/api';
import { useOnboardingSnapshot } from '@/features/onboarding/onboardingStore';
import { buildWorkbenchModel } from './workbenchModel';

interface HomeProps {
  /** 外壳透传的既有 setTab：首页不自建路由或第二套视图状态 */
  onNavigate: (tab: TabKey) => void;
}

export function Home({ onNavigate }: HomeProps) {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // onboarding 只读复用同一单例 store，不修改其状态、不新增存储 key
  const snapshot = useOnboardingSnapshot();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const body = await fetchDashboardOverview();
      setOverview(body.item);
    } catch (err: unknown) {
      setOverview(null);
      setError(err instanceof Error ? err.message : '工作台首页加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const model = overview ? buildWorkbenchModel(overview, snapshot.state) : null;

  return (
    <section className="workbench">
      {/* S26 页头收紧：标题 + 一句短说明（左）；使命进度压缩为右侧紧凑胶囊，进度唯一来自 model.progress */}
      <div className="workbench-head workbench-overview-head">
        <div className="workbench-overview-heading">
          <h2>工作台首页</h2>
          <p>证据可溯源的求职作战总览</p>
        </div>
        {model && (
          <div className="workbench-overview-progress">
            <div className="workbench-overview-progress-meta">
              <span className="workbench-overview-progress-label">求职使命进度</span>
              <span className="workbench-overview-progress-count">
                {model.progress.done}/{model.progress.total}
                {model.progress.allDone ? ' · 已全部完成' : ''}
              </span>
            </div>
            <div
              className="workbench-overview-progress-track"
              role="progressbar"
              aria-label="求职使命进度"
              aria-valuenow={model.progress.done}
              aria-valuemin={0}
              aria-valuemax={model.progress.total}
            >
              <div
                className={[
                  'workbench-overview-progress-value',
                  model.progress.allDone ? 'workbench-overview-progress-value-done' : '',
                ]
                  .join(' ')
                  .trim()}
                style={{ width: `${model.progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {loading && (
        <div className="cluster-panel-placeholder drawer-status" role="status">
          正在载入工作台首页…
        </div>
      )}

      {!loading && error && (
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
      )}

      {!loading && !error && model && (
        <div className="workbench-body">
          {model.degraded && (
            <div className="degraded-banner" role="status">
              离线分析快照：语义层未连通，当前首页指标由确定性规则与预置证据聚合生成，数字口径仍可完整追溯。
            </div>
          )}

          {/* 第一屏：关键指标高密度卡条（大数字 + 短标签；hint 口径收进 title 悬浮，不占版面） */}
          <section className="workbench-overview-section" aria-labelledby="workbench-metric-title">
            <h3 id="workbench-metric-title" className="workbench-overview-section-title">
              关键指标
            </h3>
            <div className="workbench-overview-metric-strip">
              {model.metrics.map((metric) => (
                <div
                  key={metric.key}
                  className="dashboard-stat-card workbench-overview-metric-card"
                  title={metric.hint}
                >
                  <span className="dashboard-stat-num">{metric.value}</span>
                  <span className="dashboard-stat-label">{metric.label}</span>
                </div>
              ))}
            </div>
          </section>

          {/* 紧凑入口条：五卡单行仅标题 + 「建议下一步」徽标，无 desc；点击统一走 onNavigate，suggested 高亮零改动 */}
          <section className="workbench-overview-section" aria-labelledby="workbench-cta-title">
            <h3 id="workbench-cta-title" className="workbench-overview-section-title">
              快速开始
            </h3>
            <div className="workbench-overview-entry-strip">
              {model.ctas.map((cta) => (
                <button
                  key={cta.tab}
                  type="button"
                  className={[
                    'workbench-overview-entry',
                    cta.suggested ? 'workbench-overview-entry-suggested' : '',
                  ]
                    .join(' ')
                    .trim()}
                  onClick={() => onNavigate(cta.tab)}
                >
                  <span className="workbench-overview-entry-title">{cta.title}</span>
                  {cta.suggested && (
                    <span className="verdict-pill verdict-pass workbench-overview-entry-badge">
                      建议下一步
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>

          {/* 今日待办：列表本体（状态 pill、nextStatuses tags、截断「查看全部」、空态 CTA）全保留；
              面板头只留标题，来源口径收进 title 悬浮短提示，footnote 长文案删除 */}
          <section className="dashboard-panel" aria-labelledby="workbench-todo-title">
            <div className="dashboard-panel-head">
              <h3
                id="workbench-todo-title"
                className="dashboard-panel-title"
                title="数据来源：投递追踪非终态记录 + 状态机 nextStatuses（合法下一步）；首页只读不可变更状态，最多展示前 5 条"
              >
                今日待办
              </h3>
            </div>

            {model.todos.totalCount === 0 ? (
              <div className="dashboard-empty" role="status">
                <p className="dashboard-empty-text">暂无待推进的非终态投递记录，所有投递均已进入终态。</p>
                <button
                  type="button"
                  className="filter-reset dashboard-empty-cta"
                  onClick={() => onNavigate('applications')}
                >
                  前往投递追踪
                </button>
              </div>
            ) : (
              <>
                <ul className="workbench-todo-list">
                  {model.todos.items.map((todo) => (
                    <li key={todo.applicationId} className="workbench-todo-item">
                      <span className="workbench-todo-main">
                        <span className="dashboard-todo-title">{todo.title ?? todo.jobId}</span>
                        <span className="dashboard-cell-token">{todo.jobId}</span>
                      </span>
                      <span className="workbench-todo-status">
                        <span className="verdict-pill verdict-partial">{todo.status}</span>
                      </span>
                      <span className="workbench-todo-next">
                        {todo.nextStatuses.length === 0 ? (
                          <span className="compare-cell-empty">无</span>
                        ) : (
                          todo.nextStatuses.map((next) => (
                            <span key={next} className="dashboard-next-tag">
                              {next}
                            </span>
                          ))
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
                {model.todos.truncated && (
                  <button
                    type="button"
                    className="cluster-btn cluster-btn-secondary workbench-todo-all"
                    onClick={() => onNavigate('applications')}
                  >
                    查看全部待办（共 {model.todos.totalCount} 条）
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

export default Home;
