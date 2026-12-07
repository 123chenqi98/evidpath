import { useState } from 'react';
import { JobPool } from './features/jobPool/JobPool';
import { ResumeParser } from './features/resume/ResumeParser';

type TabKey = 'jobs' | 'resume';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'jobs', label: '岗位池' },
  { key: 'resume', label: '简历解析' },
];

function App() {
  const [tab, setTab] = useState<TabKey>('jobs');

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
          {tab === 'jobs' ? <JobPool /> : <ResumeParser />}
        </div>
      </main>

      <footer className="app-footer">本产品演示数据均为虚构</footer>
    </div>
  );
}

export default App;
