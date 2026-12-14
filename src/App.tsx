import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { JobPool } from './features/jobPool/JobPool';
import { ResumeParser } from './features/resume/ResumeParser';
import { ApplicationBoard } from './features/applications/ApplicationBoard';
import { enterGuestMode, exitGuestMode, useGuestMode } from './features/applications/guestMode';
import { fetchApplications, resetDemoData } from './lib/api';
import type { ClusterLaunchSignal } from './features/cluster/ClusterWorkbench';
import { Sidebar } from './components/layout/Sidebar';
import { ProductTour } from './features/onboarding/ProductTour';
import { dismissTour, useOnboardingSnapshot } from './features/onboarding/onboardingStore';
import { AssistantFab } from './features/assistant/AssistantFab';
import { AssistantPanel } from './features/assistant/AssistantPanel';
import {
  dismissAssistantHint,
  markAssistantFirstOpenDone,
  readAssistantPrefs,
  shouldShowHint,
} from './features/assistant/assistantPrefs';
import { HOME_TAB_KEY, type TabKey } from './app/navConfig';
import { parseTabFromHash, tabToHash } from './app/tabLocation';
import { NotificationCenter } from './features/notifications/NotificationCenter';
import { MyDataPanel } from './features/account/MyDataPanel';
import { QuotaPanel } from './features/quota/QuotaPanel';
import { AuthEntry } from './features/auth/AuthEntry';
import { AuthOverlay } from './features/auth/AuthOverlay';
import { AdminEntry } from './features/admin/AdminEntry';
import { initAuth, openAuthOverlay, useAuthSnapshot } from './features/auth/authStore';

// S7 决策集群工作台按需懒加载，不增加首屏包体
const ClusterWorkbench = lazy(() =>
  import('./features/cluster/ClusterWorkbench').then((module) => ({ default: module.ClusterWorkbench })),
);

// S8 多岗位横向对比决策台按需懒加载，与集群 Tab 同一 Suspense 范式
const CompareDesk = lazy(() =>
  import('./features/compare/compareDesk').then((module) => ({ default: module.CompareDesk })),
);

// S21 网申助手按需懒加载：插件教学 + 档案字段一键复制，不增加首屏包体
const ApplyKit = lazy(() =>
  import('./features/applyKit/ApplyKit').then((module) => ({ default: module.ApplyKit })),
);

// S13 工作台首页按需懒加载：默认落地页同样不增加首屏包体
const Home = lazy(() =>
  import('./features/workbench/Home').then((module) => ({ default: module.Home })),
);

/** 根地址语义判定：空串、#、#/ 均视为首页根地址，其余 hash 进入合法性解析 */
function isRootHash(hash: string): boolean {
  return hash === '' || hash === '#' || hash === '#/';
}

function App() {
  // S36：从地址栏 hash 惰性初始化当前模块，刷新或粘贴 #/<tab> 链接可直达对应模块；
  // window 仅在初始化函数内访问，模块顶层保持纯净。无 hash/非法 hash 经解析落首页。
  const [tab, setTab] = useState<TabKey>(() => parseTabFromHash(window.location.hash));
  const guestMode = useGuestMode();
  // S54 账号模式：health/me 只探测一次；epoch 变化（登录/退出/换号）重建下方页面状态
  const auth = useAuthSnapshot();
  useEffect(() => {
    void initAuth();
  }, []);
  // 游客入口触发的滚动信号：变化后看板平滑滚动到自身入口
  const [boardScrollSignal, setBoardScrollSignal] = useState<number | undefined>(undefined);
  // 岗位抽屉「启动决策集群」信号：带 jobId 切到集群 Tab
  const [clusterSignal, setClusterSignal] = useState<ClusterLaunchSignal | null>(null);
  // S11 循岗助手浮层：开合状态由外壳持有，助手本身不持有任何视图状态
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantHintVisible, setAssistantHintVisible] = useState(() =>
    shouldShowHint(readAssistantPrefs()),
  );

  // tabRef 让 navigate 保持稳定身份（useCallback 空依赖）且总能读到当前 tab；
  // 否则下游 effect（如 ProductTour 的步骤联动 effect 依赖 onNavigate 身份）会在每次
  // 渲染后重放导航，把深链/手动切换劫持回首步并压入多余历史。
  const tabRef = useRef<TabKey>(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  // S36：统一导航入口。重复点击同一模块直接返回，不 pushState、不增加历史栈；
  // 跨模块先更新状态再压入 hash 历史。pushState 不能放进 setState 更新函数，
  // 否则 React StrictMode 开发态双调用会产生重复历史记录。
  const navigate = useCallback((nextTab: TabKey) => {
    if (nextTab === tabRef.current) {
      return;
    }
    tabRef.current = nextTab;
    setTab(nextTab);
    window.history.pushState(null, '', tabToHash(nextTab));
  }, []);

  // S36：浏览器前进/后退只按当前地址同步状态，不再 push，避免重复历史记录；
  // 若落到非法非根 hash（如手改 #/foobar 触发的同文档跳转），同步状态后用 replaceState
  // 把当前历史条目静默修正为 #/，replaceState 不改变历史栈长度与遍历位置
  useEffect(() => {
    function handlePopState() {
      const rawHash = window.location.hash;
      const nextTab = parseTabFromHash(rawHash);
      tabRef.current = nextTab;
      setTab(nextTab);
      if (nextTab === HOME_TAB_KEY && !isRootHash(rawHash)) {
        window.history.replaceState(null, '', tabToHash(HOME_TAB_KEY));
      }
    }
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  // S36：整页加载/新标签粘贴非法 hash（解析落首页但原 hash 非根）时静默 replaceState 修正为 #/，
  // 不污染历史栈；根地址与合法 hash 保持不动
  useEffect(() => {
    const rawHash = window.location.hash;
    if (!isRootHash(rawHash) && parseTabFromHash(rawHash) === HOME_TAB_KEY) {
      window.history.replaceState(null, '', tabToHash(HOME_TAB_KEY));
    }
  }, []);

  // S36：ProductTour 的联动 effect 挂载即执行；漫游未激活时不得让它改变地址，
  // 否则根地址首屏与 #/<tab> 深链会被首步（home）劫持。激活后步骤切换的联动照常透传。
  const tourSnapshot = useOnboardingSnapshot();
  // 首次访问若明确指定了模块，优先打开该模块；首页首访及主动重放仍照常漫游。
  const [skipInitialTour, setSkipInitialTour] = useState(
    () => tab !== HOME_TAB_KEY && tourSnapshot.active && !tourSnapshot.state.seen,
  );
  useEffect(() => {
    if (skipInitialTour) {
      dismissTour();
      setSkipInitialTour(false);
    }
  }, [skipInitialTour]);
  const handleTourNavigate = useCallback(
    (nextTab: TabKey) => {
      if (!tourSnapshot.active) {
        return;
      }
      navigate(nextTab);
    },
    [tourSnapshot.active, navigate],
  );

  function handleAssistantNavigate(tabKey: TabKey) {
    // 深链统一走 navigate 地址化导航，不另起状态体系；跳转后收起飞层露出目标视图
    navigate(tabKey);
    setAssistantOpen(false);
  }

  function handleAssistantFirstSend() {
    markAssistantFirstOpenDone();
    setAssistantHintVisible(false);
  }

  function handleDismissAssistantHint() {
    dismissAssistantHint();
    setAssistantHintVisible(false);
  }

  async function handleGuestEnter() {
    // 账号模式下游客入口不再展示共享演示投递：直接引导登录，个人数据只属于账号
    if (auth.enabled) {
      openAuthOverlay('login');
      navigate('applications');
      return;
    }
    enterGuestMode();
    try {
      // 确保看板存在 seed 演示记录：仅当 store 已被清空时才走 reset 接口
      const list = await fetchApplications();
      if (list.count === 0) {
        await resetDemoData();
      }
    } catch {
      // 引导失败不阻塞切换，看板视图自身会展示加载错误并可重试
    }
    navigate('applications');
    setBoardScrollSignal(Date.now());
  }

  function handleLaunchCluster(jobId: string) {
    setClusterSignal({ jobId, at: Date.now() });
    navigate('cluster');
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        {/* S41 站内消息中心：铃铛入口持真实未读红点，面板 fixed 浮层不占文档流 */}
        <div className="app-header-bar">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              循
            </span>
            <div className="brand-text">
              <h1>循岗 EvidPath</h1>
              <p className="tagline">拒绝黑盒打分，每分都有出处</p>
            </div>
          </div>
          {/* S44 免费额度 + S43 我的数据 + S41 站内消息中心 + S54 账号入口：同排 */}
          <div className="app-header-actions">
            {/* S54 账号：未开启账号模式时不渲染，旧部署页眉布局零变化 */}
            <AuthEntry />
            {/* 只读管理后台：服务端确认管理员身份后才出现 */}
            <AdminEntry />
            {/* S43 我的数据：本机数据清单 / 导出 / 迁移码 / 清除，与消息中心同排；
                S45 起按当前模块 key 重建，跨模块切换时面板自动收起，不遮挡新页面 */}
            <MyDataPanel key={`${tab}-${auth.epoch}`} />
            {/* S46 免费额度降权：页眉只留图标入口，额度数字与用尽提示点击后才可见 */}
            <QuotaPanel />
            <NotificationCenter onNavigate={navigate} activeTab={tab} />
          </div>
        </div>
      </header>

      {/* S12 外壳：app-main 满宽通栏，左列侧栏贴视口左缘全高 sticky；限宽/居中/内边距下沉到右侧 app-content-inner */}
      <main className="app-main">
        <div className="app-shell-row">
          <Sidebar activeTab={tab} onSelect={navigate} />

          <div className="app-content">
            <div className="app-content-inner">
              {guestMode && (
                <div className="guest-banner" role="status">
                  <span>当前为游客体验：演示候选人李明、演示档案与投递记录均为虚构示例；外部校招岗位及官方投递入口为真实信息</span>
                  <button
                    type="button"
                    className="guest-banner-close"
                    aria-label="关闭游客体验提示"
                    onClick={exitGuestMode}
                  >
                    ×
                  </button>
                </div>
              )}

              {/* 面板定高占位：切换视图时页面高度稳定，不发生滚动跳动；
                  S54 账号切换时按 epoch 重建，确保上一账号的简历/投递/分析状态被清空 */}
              <div className="tab-panel" key={`${tab}-${auth.epoch}`}>
                {tab === 'home' && (
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">
                        正在载入工作台首页…
                      </div>
                    }
                  >
                    <Home onNavigate={navigate} />
                  </Suspense>
                )}
                {tab === 'jobs' && (
                  <JobPool onGuestEnter={handleGuestEnter} onLaunchCluster={handleLaunchCluster} />
                )}
                {/* S50 解析完成后的「去岗位池 / 去决策集群」CTA 复用同一个 navigate，不自建路由 */}
                {tab === 'resume' && <ResumeParser onNavigate={navigate} />}
                {tab === 'applications' && <ApplicationBoard scrollSignal={boardScrollSignal} />}
                {tab === 'cluster' && (
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">
                        正在载入决策集群工作台…
                      </div>
                    }
                  >
                    <ClusterWorkbench launchSignal={clusterSignal} />
                  </Suspense>
                )}
                {tab === 'compare' && (
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">正在载入对比决策台…</div>
                    }
                  >
                    <CompareDesk />
                  </Suspense>
                )}
                {tab === 'applyKit' && (
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">
                        正在载入网申助手…
                      </div>
                    }
                  >
                    <ApplyKit />
                  </Suspense>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="app-footer">本产品演示候选人、演示档案与投递记录均为虚构示例；外部校招岗位与企业官方投递入口为真实信息</footer>

      {/* S11 循岗助手：fixed 浮层不占文档流，六个视图下均可开合，跳转经 handleAssistantNavigate 透传 */}
      <AssistantFab
        open={assistantOpen}
        hintVisible={assistantHintVisible}
        onToggle={() => setAssistantOpen((value) => !value)}
        onDismissHint={handleDismissAssistantHint}
      />
      <AssistantPanel
        key={auth.epoch}
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        onNavigate={handleAssistantNavigate}
        onFirstSend={handleAssistantFirstSend}
      />

      {/* S22 交互式产品漫游：fixed 浮层不占文档流，漫游激活时每步经 handleTourNavigate 切到真实页面，z-index 盖住助手浮层 */}
      {!skipInitialTour && <ProductTour onNavigate={handleTourNavigate} />}

      {/* S54 登录/注册覆盖层：只在账号模式下由入口或 401 引导打开 */}
      <AuthOverlay />
    </div>
  );
}

export default App;
