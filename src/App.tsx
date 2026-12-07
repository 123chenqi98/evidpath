import { useState } from 'react';
import { JobPool } from './features/jobPool/JobPool';
import { ResumeParser } from './features/resume/ResumeParser';
import { ApplicationBoard } from './features/applications/ApplicationBoard';
import { enterGuestMode, exitGuestMode, useGuestMode } from './features/applications/guestMode';
import { fetchApplications, resetDemoData } from './lib/api';

type TabKey = 'jobs' | 'resume' | 'applications';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'jobs', label: '岗位池' },
  { key: 'resume', label: '简历解析' },
  { key: 'applications', label: '投递看板' },
];

function App() {
  const [tab, setTab] = useState<TabKey>('jobs');
  const guestMode = useGuestMode();
  // 游客入口触发的滚动信号：变化后看板平滑滚动到自身入口
  const [boardScrollSignal, setBoardScrollSignal] = useState<number | undefined>(undefined);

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

      <main className="app-main">
        {guestMode && (
          <div className="guest-banner" role="status">
            <span>演示数据均为虚构，当前为游客体验</span>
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

        <nav className="app-tabs" aria-label="功能模块切换">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={tab === item.key ? 'app-tab app-tab-active' : 'app-tab'}
              aria-pressed={tab === item.key}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* 面板定高占位：切换 Tab 时页面高度稳定，不发生滚动跳动 */}
        <div className="tab-panel">
          {tab === 'jobs' && <JobPool onGuestEnter={handleGuestEnter} />}
          {tab === 'resume' && <ResumeParser />}
          {tab === 'applications' && <ApplicationBoard scrollSignal={boardScrollSignal} />}
        </div>
      </main>

      <footer className="app-footer">本产品演示数据均为虚构</footer>
    </div>
  );
}

export default App;
