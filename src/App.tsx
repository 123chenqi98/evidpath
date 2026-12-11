import { lazy, Suspense, useState } from 'react';
import { JobPool } from './features/jobPool/JobPool';
import { ResumeParser } from './features/resume/ResumeParser';
import { ApplicationBoard } from './features/applications/ApplicationBoard';
import { enterGuestMode, exitGuestMode, useGuestMode } from './features/applications/guestMode';
import { fetchApplications, resetDemoData } from './lib/api';
import type { ClusterLaunchSignal } from './features/cluster/ClusterWorkbench';
import { Sidebar } from './components/layout/Sidebar';
import { ProductTour } from './features/onboarding/ProductTour';
import { AssistantFab } from './features/assistant/AssistantFab';
import { AssistantPanel } from './features/assistant/AssistantPanel';
import {
  dismissAssistantHint,
  markAssistantFirstOpenDone,
  readAssistantPrefs,
  shouldShowHint,
} from './features/assistant/assistantPrefs';
import type { TabKey } from './app/navConfig';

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

function App() {
  // S13：首次打开与刷新都默认落在工作台首页，不再默认 jobs
  const [tab, setTab] = useState<TabKey>('home');
  const guestMode = useGuestMode();
  // 游客入口触发的滚动信号：变化后看板平滑滚动到自身入口
  const [boardScrollSignal, setBoardScrollSignal] = useState<number | undefined>(undefined);
  // 岗位抽屉「启动决策集群」信号：带 jobId 切到集群 Tab
  const [clusterSignal, setClusterSignal] = useState<ClusterLaunchSignal | null>(null);
  // S11 循岗助手浮层：开合状态由外壳持有，助手本身不持有任何视图状态
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantHintVisible, setAssistantHintVisible] = useState(() =>
    shouldShowHint(readAssistantPrefs()),
  );

  function handleAssistantNavigate(tabKey: TabKey) {
    // 深链统一走既有 setTab 信号模式，不另起状态体系；跳转后收起飞层露出目标视图
    setTab(tabKey);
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
    setTab('applications');
    setBoardScrollSignal(Date.now());
  }

  function handleLaunchCluster(jobId: string) {
    setClusterSignal({ jobId, at: Date.now() });
    setTab('cluster');
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            循
          </span>
          <div className="brand-text">
            <h1>循岗 EvidPath</h1>
            <p className="tagline">拒绝黑盒打分，每分都有出处</p>
          </div>
        </div>
      </header>

      {/* S12 外壳：app-main 满宽通栏，左列侧栏贴视口左缘全高 sticky；限宽/居中/内边距下沉到右侧 app-content-inner */}
      <main className="app-main">
        <div className="app-shell-row">
          <Sidebar activeTab={tab} onSelect={setTab} />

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

              {/* 面板定高占位：切换视图时页面高度稳定，不发生滚动跳动 */}
              <div className="tab-panel">
                {tab === 'home' && (
                  <Suspense
                    fallback={
                      <div className="cluster-panel-placeholder drawer-status">
                        正在载入工作台首页…
                      </div>
                    }
                  >
                    <Home onNavigate={setTab} />
                  </Suspense>
                )}
                {tab === 'jobs' && (
                  <JobPool onGuestEnter={handleGuestEnter} onLaunchCluster={handleLaunchCluster} />
                )}
                {tab === 'resume' && <ResumeParser />}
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
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        onNavigate={handleAssistantNavigate}
        onFirstSend={handleAssistantFirstSend}
      />

      {/* S22 交互式产品漫游：fixed 浮层不占文档流，每步经 setTab 切到真实页面，z-index 盖住助手浮层 */}
      <ProductTour onNavigate={setTab} />
    </div>
  );
}

export default App;
