import { useEffect, useState, type FormEvent } from 'react';
import './admin.css';

const tabs = { users: '用户', resumes: '简历版本', applications: '投递记录' } as const;
type Kind = keyof typeof tabs;
type Overview = { counts: Record<Kind, number>; statuses: string[] };
type Filters = { username: string; company: string; status: string; start: string; end: string };
type Cell = string | number | null;
type Result = { columns: { key: string; label: string }[]; items: Record<string, Cell>[]; total: number; page: number; pageSize: number };
const blank: Filters = { username: '', company: '', status: '', start: '', end: '' };
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
const describe = (err: unknown) => err instanceof Error ? err.message : '请求失败，请重试';

class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request(path: string, options?: RequestInit) {
  const response = await fetch('/api/' + path, { ...options, cache: 'no-store' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new RequestError(response.status, body?.error?.message ?? '请求失败，请重试');
  }
  return response;
}

function format(key: string, value: Cell) {
  if (key === 'is_default') return value ? '是' : '否';
  if (value === null || value === '') return '—';
  if (key.endsWith('_at') && typeof value === 'string') {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return dateFormat.format(date);
  }
  return value;
}

export default function AdminPage() {
  const [access, setAccess] = useState<'checking' | 'login' | 'denied' | 'ready' | 'unavailable'>('checking');
  const [overview, setOverview] = useState<Overview>();
  const [kind, setKind] = useState<Kind>('users');
  const [draft, setDraft] = useState<Filters>(blank);
  const [query, setQuery] = useState({ filters: blank, page: 1 });
  const [result, setResult] = useState<Result>();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  function handleFailure(err: unknown) {
    if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
      setOverview(undefined);
      setResult(undefined);
      setAccess(err.status === 401 ? 'login' : 'denied');
    } else {
      setError(describe(err));
    }
  }

  async function checkAccess(signal?: AbortSignal) {
    setAccess('checking');
    setError('');
    try {
      const response = await request('admin/overview', { signal });
      const data: Overview = await response.json();
      if (signal?.aborted) return;
      setOverview(data);
      setAccess('ready');
    } catch (err) {
      if (signal?.aborted) return;
      setAccess('unavailable');
      handleFailure(err);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void checkAccess(controller.signal);
    return () => controller.abort();
  }, []);

  const params = new URLSearchParams(Object.entries(query.filters).filter(([, value]) => value !== ''));
  const filterString = params.toString();
  const pageNumber = query.page;

  useEffect(() => {
    if (access !== 'ready') return;
    const controller = new AbortController();
    setLoading(true);
    setResult(undefined);
    setError('');
    setNotice('');
    const search = new URLSearchParams(filterString);
    search.set('page', String(pageNumber));
    void request(`admin/${kind}?${search}`, { signal: controller.signal })
      .then(r => r.json())
      .then((data: Result) => { if (!controller.signal.aborted) setResult(data); })
      .catch((err: unknown) => { if (!controller.signal.aborted) handleFailure(err); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [access, kind, query]);

  function refresh() {
    setResult(undefined);
    void checkAccess();
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const data = new FormData(event.currentTarget);
    try {
      await request('auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: data.get('username'), password: data.get('password') }),
      });
      await checkAccess();
    } catch (err) { setError(describe(err)); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    setError('');
    try {
      await request('auth/logout', { method: 'POST' });
      setOverview(undefined);
      setResult(undefined);
      setDraft(blank);
      setQuery({ filters: blank, page: 1 });
      setNotice('');
      setAccess('login');
    } catch (err) { handleFailure(err); }
    finally { setBusy(false); }
  }

  async function download() {
    setExporting(true);
    setError('');
    setNotice('');
    try {
      const response = await request(`admin/${kind}/export?${filterString}`);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `循岗-${tabs[kind]}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice('已发起 Excel 下载');
    } catch (err) { handleFailure(err); }
    finally { setExporting(false); }
  }

  const field = (key: keyof Filters, label: string, type = 'text') => (
    <label>{label}<input type={type} value={draft[key]} maxLength={120} onChange={e => setDraft({ ...draft, [key]: e.target.value })} /></label>
  );
  const lastPage = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const canEdit = !loading && !exporting && !busy;

  return <div className="admin-shell">
    <header className="admin-header">
      <a href="/">循岗 EvidPath</a>
      <div>
        <a href="/">返回工作台首页</a>
        {(access === 'ready' || access === 'denied') && <button disabled={busy || exporting} onClick={() => void logout()}>退出账号</button>}
      </div>
    </header>
    <main className="admin-main">
      <h1>数据管理后台</h1>
      <p className="admin-intro">查询账号、简历版本与站内投递记录。所有时间均为北京时间。</p>
      {access === 'checking' && <p role="status">正在检查账号权限…</p>}
      {access === 'unavailable' && <button onClick={refresh}>重试连接</button>}
      {access === 'denied' && <p className="admin-panel">当前账号没有管理权限。可退出后登录已授权的账号。</p>}
      {access === 'login' && <form className="admin-login admin-panel" onSubmit={login}>
        <h2>管理员登录</h2>
        <label>用户名<input name="username" autoComplete="username" required maxLength={24} /></label>
        <label>密码<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
        <button className="admin-primary" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
      </form>}
      {access === 'ready' && overview && <>
        <section className="admin-summary" aria-label="数据概览">
          {(Object.keys(tabs) as Kind[]).map(key => <div className="admin-panel" key={key}>
            <span>{tabs[key]}</span><strong>{overview.counts[key].toLocaleString('zh-CN')}</strong>
          </div>)}
        </section>
        <section className="admin-panel admin-query" aria-label="查询数据" aria-busy={loading}>
          <div className="admin-toolbar">
            <nav aria-label="数据类别">
              {(Object.keys(tabs) as Kind[]).map(key => <button type="button" aria-pressed={key === kind} key={key}
                disabled={exporting || busy} onClick={() => {
                  if (key === kind) return;
                  setResult(undefined);
                  setKind(key); setDraft(blank); setQuery({ filters: blank, page: 1 });
                }}>{tabs[key]}</button>)}
            </nav>
            <button type="button" disabled={!canEdit} onClick={refresh}>刷新数据</button>
          </div>
          <form className="admin-filters" onSubmit={e => {
            e.preventDefault();
            setResult(undefined);
            setQuery({ filters: draft, page: 1 });
          }}>
            {field('username', '用户名')}
            {kind === 'applications' && <>
              {field('company', '公司')}
              <label>投递状态<select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
                <option value="">全部</option>
                {overview.statuses.map(status => <option key={status}>{status}</option>)}
              </select></label>
            </>}
            {field('start', '起始日期', 'date')}
            {field('end', '结束日期', 'date')}
            <div className="admin-buttons">
              <button className="admin-primary" disabled={!canEdit}>查询</button>
              <button type="button" disabled={!canEdit} onClick={() => {
                setResult(undefined);
                setDraft(blank); setQuery({ filters: blank, page: 1 });
              }}>清空</button>
            </div>
          </form>
          <div className="admin-toolbar">
            <span role="status">{loading ? '正在查询…' : result ? `共 ${result.total} 条` : '等待查询结果'}</span>
            <button type="button" disabled={!canEdit || !result?.total} onClick={() => void download()}>
              {exporting ? '正在生成…' : '导出筛选结果（Excel）'}
            </button>
          </div>
          {result && (result.items.length ? <div className="admin-table-wrap" tabIndex={0} aria-label="筛选结果">
            <table>
              <thead><tr>{result.columns.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
              <tbody>{result.items.map((item, index) => <tr key={index}>
                {result.columns.map(({ key }) => <td key={key}>{format(key, item[key])}</td>)}
              </tr>)}</tbody>
            </table>
          </div> : <p className="admin-empty">没有符合条件的记录。</p>)}
          {result && lastPage > 1 && <div className="admin-pagination">
            <button disabled={!canEdit || pageNumber <= 1} onClick={() => setQuery({ ...query, page: pageNumber - 1 })}>上一页</button>
            <span>第 {pageNumber} / {lastPage} 页</span>
            <button disabled={!canEdit || pageNumber >= lastPage} onClick={() => setQuery({ ...query, page: pageNumber + 1 })}>下一页</button>
          </div>}
        </section>
      </>}
      {error && <p className="admin-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </main>
  </div>;
}
