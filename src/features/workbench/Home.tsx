// S13 工作台首页：全站默认落地页，只读聚合 dashboard overview；onboarding 进度仅在模型层保留，首页不再渲染。
// S26 减法重构（NowClaw 高密度模块风格）：删除长文案与独立 hero，
// 指标四卡上移第一屏，快速开始改单行紧凑入口条，今日待办去 footnote；模型层与取数口径零改动。
// S35 减法：移除页头右侧「求职使命进度」胶囊及其 progressbar 读屏文案，页头只保留标题区；底层进度存储与 model 字段不动。
// S39 首次进入认知减负：第一屏顶部新增「现在做这一步」动作卡（步骤序号 + 模块名 + ≤20 字白话 + 一句话动作 + 主按钮
// 与「重看新手漫游」次按钮），入口卡补白话解释；该卡只表达四步使命的当前一步，不读 todos，故与「今日待办」零重复。
// S59 职责边界：首页=概览 + 下一步。待办最多 3 条、溢出只留一句「还有 N 条，去追踪页处理」，
// 条目结构与排序复用追踪页同一份纯函数；投递相关指标卡点击带状态筛选深链追踪页，不引入路由库。
// 纪律：
// 1. 取数范式对齐 Dashboard：useState/useEffect + fetchDashboardOverview，加载/错误/空态/降级四态齐备。
// 2. 聚合/映射/截断/兜底全部在 workbenchModel 与 trackingModel 纯函数，本组件只做取数注入与渲染。
// 3. 全程只读：不建单、不改状态、不持久化、不调写接口；所有 CTA/查看全部/去处理只经 onNavigate 深链。
//    重看漫游只调用既有 startTour（内存态翻转），不新增任何存储键。
import { useCallback, useEffect, useState } from 'react';
import type { TabKey } from '@/app/navConfig';
import type { DashboardOverview } from '@/types';
import { fetchDashboardOverview } from '@/lib/api';
import { startTour, useOnboardingSnapshot } from '@/features/onboarding/onboardingStore';
import { openAuthOverlay, useAuthSnapshot } from '@/features/auth/authStore';
import { statusTone, type TrackingFilterKey } from '@/features/applications/trackingModel';
import { buildWorkbenchModel } from './workbenchModel';

interface HomeProps {
  /** 外壳透传的既有 setTab：首页不自建路由或第二套视图状态 */
  onNavigate: (tab: TabKey) => void;
  /** S59 指标卡与待办溢出深链：带状态筛选落到追踪页，参数由外壳透传 */
  onOpenTracking: (filter: TrackingFilterKey) => void;
}

export function Home({ onNavigate, onOpenTracking }: HomeProps) {
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // onboarding 只读复用同一单例 store，不修改其状态、不新增存储 key
  const snapshot = useOnboardingSnapshot();
  // S54 账号模式：首页聚合的是个人数据，未登录时给登录引导，不展示共享内存指标
  const auth = useAuthSnapshot();
  const needsLogin = auth.ready && auth.enabled && !auth.user;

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
    if (!auth.ready) return;
    if (needsLogin) {
      setLoading(false);
      return;
    }
    void load();
  }, [auth.ready, needsLogin, load]);

  const model = overview ? buildWorkbenchModel(overview, snapshot.state) : null;
  // 待办空态分流用：投递总数为 0 说明从未建单，应引导去岗位池而不是去投递追踪
  const applicationTotal =
    model?.metrics.find((metric) => metric.key === 'applicationsTotal')?.value ?? 0;

  return (
    <section className="workbench">
      {/* 页头只保留标题区（标题 + 一句短说明）；S35 已移除右侧使命进度胶囊与 progressbar 读屏文案，容器类保留避免布局塌陷 */}
      <div className="workbench-head workbench-overview-head">
        <div className="workbench-overview-heading">
          <h2>工作台首页</h2>
          <p>证据可溯源的求职作战总览</p>
        </div>
      </div>

      {needsLogin && (
        <div className="dashboard-empty auth-required-card" role="status">
          <p className="auth-required-title">登录后查看个人工作台首页</p>
          <p className="auth-required-text">
            首页指标来自你账号下的投递与档案；未登录也可浏览公共岗位、在本机解析简历。
          </p>
          <button
            type="button"
            className="cluster-btn cluster-btn-secondary"
            onClick={() => openAuthOverlay('login')}
          >
            登录 / 注册
          </button>
        </div>
      )}

      {!needsLogin && loading && (
        <div className="cluster-panel-placeholder drawer-status" role="status">
          正在载入工作台首页…
        </div>
      )}

      {!needsLogin && !loading && error && (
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

      {!needsLogin && !loading && !error && model && (
        <div className="workbench-body">
          {model.degraded && (
            <div className="degraded-banner" role="status">
              当前为离线快照：未接入外部模型，首页指标由确定性规则与预置证据聚合生成，数字口径仍可完整追溯。
            </div>
          )}

          {/* 第一屏焦点：现在做这一步。只讲四步使命的当前一步，不列投递待办，与下方「今日待办」不重复表达 */}
          <section className="workbench-next" aria-labelledby="workbench-next-title">
            <div className="workbench-next-copy">
              <p className="workbench-next-step">
                {model.nextAction.allDone
                  ? '四步使命已完成'
                  : `第 ${model.progress.done + 1} / ${model.progress.total} 步`}
              </p>
              <h3 id="workbench-next-title" className="workbench-next-title">
                {model.nextAction.allDone ? model.nextAction.title : `现在做：${model.nextAction.title}`}
                <span className="workbench-next-plain">· {model.nextAction.plain}</span>
              </h3>
              <p className="workbench-next-action">{model.nextAction.action}</p>
            </div>
            <div className="workbench-next-actions">
              <button
                type="button"
                className="cluster-btn cluster-btn-primary"
                onClick={() => onNavigate(model.nextAction.tab)}
              >
                {model.nextAction.actionLabel}
              </button>
              <button
                type="button"
                className="cluster-btn cluster-btn-secondary"
                title="首次进入时跳过或关闭了漫游？随时可以在这里重看"
                onClick={startTour}
              >
                重看新手漫游
              </button>
            </div>
          </section>

          {/* 第一屏：关键指标高密度卡条（大数字 + 短标签；hint 口径收进 title 悬浮，不占版面）
              投递相关两张卡可点击，带状态筛选深链追踪页；分析类两张卡无对应投递状态，保持只读 */}
          <section className="workbench-overview-section" aria-labelledby="workbench-metric-title">
            <h3 id="workbench-metric-title" className="workbench-overview-section-title">
              关键指标
            </h3>
            <div className="workbench-overview-metric-strip">
              {model.metrics.map((metric) => {
                const target = metric.filter;
                const body = (
                  <>
                    <span className="dashboard-stat-num">{metric.value}</span>
                    <span className="dashboard-stat-label">{metric.label}</span>
                  </>
                );
                return target ? (
                  <button
                    key={metric.key}
                    type="button"
                    className="dashboard-stat-card workbench-overview-metric-card workbench-metric-action"
                    title={`${metric.hint}｜点击去投递追踪查看`}
                    onClick={() => onOpenTracking(target)}
                  >
                    {body}
                  </button>
                ) : (
                  <div
                    key={metric.key}
                    className="dashboard-stat-card workbench-overview-metric-card"
                    title={metric.hint}
                  >
                    {body}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 紧凑入口条：五卡单行仅标题 + 白话解释 + 「建议下一步」徽标；点击统一走 onNavigate */}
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
                  <span className="workbench-overview-entry-head">
                    <span className="workbench-overview-entry-title">{cta.title}</span>
                    {cta.suggested && (
                      <span className="verdict-pill verdict-pass workbench-overview-entry-badge">
                        建议下一步
                      </span>
                    )}
                  </span>
                  <span className="workbench-overview-entry-plain">{cta.plain}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 今日待办：最多 3 条预览（与追踪页同一份条目结构），溢出只留一句去追踪页处理；
              面板头只留标题，来源口径收进 title 悬浮短提示 */}
          <section className="dashboard-panel" aria-labelledby="workbench-todo-title">
            <div className="dashboard-panel-head">
              <h3
                id="workbench-todo-title"
                className="dashboard-panel-title"
                title="数据来源：投递追踪非终态记录 + 状态机 nextStatuses（合法下一步）；首页只读不可变更状态，最多展示前 3 条"
              >
                今日待办
              </h3>
            </div>

            {model.todos.totalCount === 0 ? (
              <div className="dashboard-empty" role="status">
                {applicationTotal === 0 ? (
                  <>
                    <p className="dashboard-empty-text">
                      还没有任何投递记录。到岗位池挑一个岗位加入投递追踪，这里就会出现待推进的下一步。
                    </p>
                    <button
                      type="button"
                      className="filter-reset dashboard-empty-cta"
                      onClick={() => onNavigate('jobs')}
                    >
                      去岗位池挑岗位
                    </button>
                  </>
                ) : (
                  <>
                    <p className="dashboard-empty-text">暂无待推进的非终态投递记录，所有投递均已进入终态。</p>
                    <button
                      type="button"
                      className="filter-reset dashboard-empty-cta"
                      onClick={() => onOpenTracking('terminal')}
                    >
                      去追踪页复盘
                    </button>
                  </>
                )}
              </div>
            ) : (
              <>
                <ul className="workbench-todo-list">
                  {model.todos.items.map((todo) => (
                    <li key={todo.id} className="workbench-todo-item">
                      <span className="workbench-todo-main">
                        <span className="dashboard-todo-title">{todo.title ?? todo.jobId}</span>
                        <span className="dashboard-cell-token">{todo.jobId}</span>
                      </span>
                      <span className="workbench-todo-status">
                        <span className={`verdict-pill verdict-${statusTone(todo.status)}`}>{todo.status}</span>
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
                    onClick={() => onOpenTracking('actionable')}
                  >
                    还有 {model.todos.overflowCount} 条，去追踪页处理
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* 兜底空态：overview 成功返回但 item 缺失时也要给可执行动作，不允许只留一句「暂无数据」 */}
      {!loading && !error && !model && (
        <div className="dashboard-empty" role="status">
          <p className="dashboard-empty-text">
            首页指标尚未生成。你可以先到简历解析上传自己的 PDF。
          </p>
          <button
            type="button"
            className="filter-reset dashboard-empty-cta"
            onClick={() => onNavigate('resume')}
          >
            去解析简历
          </button>
        </div>
      )}
    </section>
  );
}

export default Home;
