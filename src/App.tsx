import { JobPool } from './features/jobPool/JobPool';

function App() {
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
        <JobPool />
      </main>

      <footer className="app-footer">本产品演示数据均为虚构</footer>
    </div>
  );
}

export default App;
