// 管理后台入口：仅当服务端确认当前账号在 EVIDPATH_ADMIN_USER_IDS 中时渲染。
// 前端隐藏只是体验层；/api/admin/* 仍由服务端逐请求校验，不能凭入口可见性授权。
import { useEffect, useState } from 'react';
import { useAuthSnapshot } from '../auth/authStore';

export function AdminEntry() {
  const auth = useAuthSnapshot();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!auth.enabled || !auth.user) {
      setIsAdmin(false);
      return;
    }
    const controller = new AbortController();
    fetch('/api/admin/overview', { cache: 'no-store', signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setIsAdmin(response.ok);
      })
      .catch(() => {
        // 网络抖动时不显示入口；直接访问 /admin 仍可由后台页面重试
        if (!controller.signal.aborted) setIsAdmin(false);
      });
    return () => controller.abort();
  }, [auth.enabled, auth.user?.id, auth.epoch]);

  if (!isAdmin) return null;

  return (
    <a className="auth-entry-btn auth-admin-link" href="/admin" title="查询全部账号、简历版本与投递记录">
      管理后台
    </a>
  );
}
