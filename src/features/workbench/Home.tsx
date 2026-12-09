// S13 工作台首页：全站默认落地页，只读聚合 dashboard overview 与 onboarding 使命进度。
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
      <div className="workbench-head">
        <h2>工作台首页</h2>
        <p>
          拒绝黑盒打分，每分都有出处。一屏聚合求职使命进度、快速开始入口、今日待办与关键指标；首页只做只读总览，
          所有动作深链到对应功能页完成，全部演示数据均为虚构。
        </p>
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

          {/* 第一块：欢迎区 + 求职使命进度条（进度唯一来自 deriveProgress） */}
          <section className="dashboard-panel workbench-hero" aria-labelledby="workbench-hero-title">
            <h3 id="workbench-hero-title" className="workbench-welcome-title">
              欢迎回到循岗工作台
            </h3>
            <p className="workbench-welcome-copy">
              沿着「准备 → 发现 → 决策 → 追踪」四步使命推进，每个评分与建议都保留可逐条溯源的原文证据。
            </p>
            <div className="workbench-progress">
              <div className="workbench-progress-meta">
                <span className="workbench-progress-label">求职使命进度</span>
                <span className="workbench-progress-count">
                  已完成 {model.progress.done}/{model.progress.total} 步
                  {model.progress.allDone ? ' · 四步使命已全部完成' : ''}
                </span>
              </div>
              <div
                className="workbench-progress-track"
                role="progressbar"
                aria-label="求职使命进度"
                aria-valuenow={model.progress.done}
                aria-valuemin={0}
                aria-valuemax={model.progress.total}
              >
                <div
                  className={[
                    'workbench-progress-value',
                    model.progress.allDone ? 'workbench-progress-value-done' : '',
                  ]
                    .join(' ')
                    .trim()}
                  style={{ width: `${model.progressPercent}%` }}
                />
              </div>
            </div>
          </section>

          {/* 第二块：快速开始 CTA（建议下一步由纯函数映射，点击统一走 onNavigate） */}
          <section className="dashboard-panel" aria-labelledby="workbench-cta-title">
            <div className="dashboard-panel-head">
              <div>
                <h3 id="workbench-cta-title" className="dashboard-panel-title">
                  快速开始
                </h3>
                <p className="dashboard-panel-source">
                  按四步使命顺序推荐下一步，高亮卡即当前待办使命；点击卡片直接深链到对应功能页执行真实动作
                </p>
              </div>
            </div>
            <div className="workbench-cta-grid">
              {model.ctas.map((cta) => (
                <button
                  key={cta.tab}
                  type="button"
                  className={['workbench-cta', cta.suggested ? 'workbench-cta-suggested' : '']
                    .join(' ')
                    .trim()}
                  onClick={() => onNavigate(cta.tab)}
                >
                  <span className="workbench-cta-title">
                    {cta.title}
                    {cta.suggested && (
                      <span className="verdict-pill verdict-pass workbench-cta-badge">建议下一步</span>
                    )}
                  </span>
                  <span className="workbench-cta-desc">{cta.desc}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 第三块：今日待办（overview.todos 截断前 5 条，只读不流转状态） */}
          <section className="dashboard-panel" aria-labelledby="workbench-todo-title">
            <div className="dashboard-panel-head">
              <div>
                <h3 id="workbench-todo-title" className="dashboard-panel-title">
                  今日待办
                </h3>
                <p className="dashboard-panel-source">
                  数据来源：投递追踪非终态记录 + 状态机 nextStatuses（合法下一步，首页只读不可变更状态），最多展示前 5 条
                </p>
              </div>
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

            <p className="dashboard-footnote">
              首页只读：状态推进、备注编辑与建单请前往「投递追踪」操作，首页不做任何写入。
            </p>
          </section>

          {/* 第四块：关键指标（四项取值均可溯源，零值显示 0，无 NaN/undefined、无伪造趋势） */}
          <section className="dashboard-panel" aria-labelledby="workbench-metric-title">
            <div className="dashboard-panel-head">
              <div>
                <h3 id="workbench-metric-title" className="dashboard-panel-title">
                  关键指标
                </h3>
                <p className="dashboard-panel-source">
                  数据来源：GET /api/dashboard/overview 真实字段；仅展示当前快照，不提供后端未给出的趋势/环比
                </p>
              </div>
            </div>
            <div className="workbench-metric-grid">
              {model.metrics.map((metric) => (
                <div key={metric.key} className="dashboard-stat-card workbench-metric-card">
                  <span className="dashboard-stat-num">{metric.value}</span>
                  <span className="dashboard-stat-label">{metric.label}</span>
                  <span className="workbench-metric-hint">{metric.hint}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

export default Home;
