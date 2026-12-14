import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/global.css';

const AdminPage = React.lazy(() => import('./features/admin/AdminPage'));
const isAdminPage = /^\/admin\/?$/.test(window.location.pathname);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {isAdminPage ? <React.Suspense fallback={<p role="status">正在加载管理后台…</p>}><AdminPage /></React.Suspense> : <App />}
  </React.StrictMode>,
);
