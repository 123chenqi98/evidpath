// S41 站内消息中心：顶栏铃铛入口 + 下拉开合面板。
// 纪律：
// 1. 通知全部来自真实数据（GET /api/jobs 的岗位截止日、GET /api/applications 的 status/updatedAt、
//    本机订阅条件），不新造接口、不写业务数据、不改投递状态机。
// 2. 无数据时显示「暂无提醒」空态，绝不填充占位通知；不接浏览器 Notification 授权、不接外部服务。
// 3. 已读/订阅/状态基线只走 localStorage（key 前缀 evidpath:notifications:v1:），全部 try/catch 降级。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findNavSubItem } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import { fetchApplications, fetchJobs } from '@/lib/api';
import type { ApplicationView, Job } from '@/types';
import {
  buildNotifications,
  collectSubscriptionOptions,
  countUnread,
  describeSubscription,
  formatChinaDateTime,
  groupNotifications,
  isNotificationRead,
  type AppNotification,
} from './notificationModel';
import {
  addNotificationSubscription,
  markNotificationRead,
  markNotificationsRead,
  readNotificationsSnapshot,
  removeNotificationSubscription,
  syncApplicationStatuses,
  useNotificationsSnapshot,
} from './notificationStore';

interface NotificationCenterProps {
  onNavigate: (tab: TabKey) => void;
  /** S45：当前模块。模块切换（侧栏 / 深链 / 前进后退）时面板必须自动收起，避免浮层遮挡新页面 */
  activeTab: TabKey;
}

interface NotificationData {
  jobs: Job[];
  applications: ApplicationView[];
  /** S46：投递接口响应信封自报的来源，fictional_seed 即旧版本共享内存记录 */
  applicationsSource: string;
  /** 本次拉取之前的投递状态基线：用于判定「真实状态变更」，并在展示期间保持不变 */
  previousStatuses: Record<string, string>;
  at: number;
}

/** 跳转按钮文案：模块名来自 S10 唯一导航配置，不另写一套叫法 */
function jumpLabel(tab: TabKey): string {
  const item = findNavSubItem(tab);
  return item ? item.label : '查看';
}

export function NotificationCenter({ onNavigate, activeTab }: NotificationCenterProps) {
  const snapshot = useNotificationsSnapshot();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<NotificationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draftCity, setDraftCity] = useState('');
  const [draftDirection, setDraftDirection] = useState('');

  // 只读复用既有接口；两个请求互不阻塞，任一失败仍用另一份真实数据出提醒
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jobsResult, applicationsResult] = await Promise.allSettled([
        fetchJobs(),
        fetchApplications(),
      ]);
      if (jobsResult.status === 'rejected' && applicationsResult.status === 'rejected') {
        setError('提醒数据加载失败，请稍后重试');
        setData(null);
        return;
      }
      const jobs = jobsResult.status === 'fulfilled' ? jobsResult.value.items : [];
      const applications =
        applicationsResult.status === 'fulfilled' ? applicationsResult.value.items : [];
      // S46：原样透传响应信封的 source，历史共享来源判定由模型统一负责，界面不另立第二套口径
      const applicationsSource =
        applicationsResult.status === 'fulfilled' ? applicationsResult.value.source : '';
      const previousStatuses = readNotificationsSnapshot().statuses;
      setData({ jobs, applications, applicationsSource, previousStatuses, at: Date.now() });
      // 先取旧基线再刷新，保证下一次拉取能识别出真实的投递状态变更
      syncApplicationStatuses(applications);
    } catch {
      setError('提醒数据加载失败，请稍后重试');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // 首屏加载一次，铃铛红点在用户打开面板之前就是真实未读数
  useEffect(() => {
    void load();
  }, [load]);

  // 点击铃铛打开时重新拉一次：在投递看板改完状态再回来，能立刻看到「状态变更」
  const refreshedSinceOpen = useRef(false);
  useEffect(() => {
    if (!open) {
      refreshedSinceOpen.current = false;
      return;
    }
    if (refreshedSinceOpen.current) return;
    refreshedSinceOpen.current = true;
    void load();
  }, [open, load]);

  // S45：模块 tab 一变就收起面板（侧栏跳转 / 深链 / 浏览器前进后退都会改 tab）。
  // 面板与遮罩都是 position: fixed 的 display 切换浮层，收起不占用文档流、
  // 也不触发过渡动画，因此既不会遮挡新页面，也不会造成布局跳动。
  useEffect(() => {
    setOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const notifications = useMemo(() => {
    if (!data) return [];
    return buildNotifications({
      jobs: data.jobs,
      applications: data.applications,
      applicationsSource: data.applicationsSource,
      previousStatuses: data.previousStatuses,
      subscriptions: snapshot.subscriptions,
      now: new Date(data.at),
    });
  }, [data, snapshot.subscriptions]);

  const groups = useMemo(() => groupNotifications(notifications), [notifications]);
  const unread = countUnread(notifications, snapshot.readIds);
  const options = useMemo(() => collectSubscriptionOptions(data?.jobs ?? []), [data]);
  const canSubscribe = draftCity.length > 0 || draftDirection.length > 0;

  function handleJump(item: AppNotification) {
    markNotificationRead(item.id);
    setOpen(false);
    onNavigate(item.tab);
  }

  function handleMarkAll() {
    markNotificationsRead(notifications.map((item) => item.id));
  }

  function handleSubscribe() {
    const created = addNotificationSubscription(
      { city: draftCity, direction: draftDirection },
      new Date().toISOString(),
    );
    if (!created) return;
    setDraftCity('');
    setDraftDirection('');
  }

  const bellLabel =
    unread > 0 ? `站内消息中心，${unread} 条未读` : '站内消息中心，暂无未读';

  return (
    <div className="notification-center">
      <button
        type="button"
        className="notification-bell"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={bellLabel}
        title={bellLabel}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          className="notification-bell-icon"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M8 1.9a3.5 3.5 0 0 0-3.5 3.5v2.3L3.3 9.5v1h9.4v-1L11.5 7.7V5.4A3.5 3.5 0 0 0 8 1.9Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M6.4 12.3a1.6 1.6 0 0 0 3.2 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
        <span className="notification-bell-label">消息</span>
        {unread > 0 && (
          <span className="notification-bell-count" aria-live="polite">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      <div
        className={['notification-backdrop', open ? 'notification-backdrop-open' : '']
          .join(' ')
          .trim()}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      <section
        className={['notification-panel', open ? 'notification-panel-open' : ''].join(' ').trim()}
        role="dialog"
        aria-label="站内消息中心"
        aria-hidden={!open}
      >
        <header className="notification-panel-head">
          <div>
            <h2>站内消息中心</h2>
            {/* S46：投递类提醒可能来自旧版本共享内存，副标题如实说明「旧记录」前缀的含义 */}
            <p>截止提醒 / 状态变更 / 岗位订阅 · 带「旧记录」前缀的不是你的投递</p>
          </div>
          <button
            type="button"
            className="notification-panel-close"
            aria-label="关闭站内消息中心"
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </header>

        <div className="notification-toolbar">
          <span className="notification-toolbar-count">
            共 {notifications.length} 条 · 未读 <b>{unread}</b> 条
          </span>
          <button
            type="button"
            className="notification-mark-all"
            disabled={unread === 0}
            onClick={handleMarkAll}
          >
            全部标记已读
          </button>
        </div>

        <div className="notification-body">
          {loading && (
            <p className="notification-empty" role="status">
              正在加载真实提醒数据…
            </p>
          )}

          {!loading && error && (
            <div className="notification-error" role="alert">
              <span>{error}</span>
              <button type="button" className="notification-mark-all" onClick={() => void load()}>
                重新加载
              </button>
            </div>
          )}

          {!loading && !error && notifications.length === 0 && (
            <p className="notification-empty-global">
              暂无提醒：当前没有 7 天内截止的岗位、投递状态变化或订阅命中的岗位。
            </p>
          )}

          {!loading &&
            !error &&
            groups.map((group) => (
              <section className="notification-group" key={group.kind} aria-label={group.label}>
                <h3 className="notification-group-head">
                  <span>{group.label}</span>
                  <span className="notification-group-count">{group.items.length} 条</span>
                </h3>

                {group.items.length === 0 ? (
                  <p className="notification-empty">暂无提醒</p>
                ) : (
                  <ul className="notification-list">
                    {group.items.map((item) => {
                      const read = isNotificationRead(item.id, snapshot.readIds);
                      return (
                        <li
                          key={item.id}
                          className={read ? 'notification-item is-read' : 'notification-item'}
                        >
                          {!read && <span className="notification-item-dot" aria-hidden="true" />}
                          <span className="notification-item-title">{item.title}</span>
                          <p className="notification-item-detail">{item.detail}</p>
                          <div className="notification-item-foot">
                            <span className="notification-item-time">
                              {item.kind === 'deadline'
                                ? `截止日 ${item.at}`
                                : formatChinaDateTime(item.at)}
                            </span>
                            <div className="notification-item-actions">
                              {!read && (
                                <button
                                  type="button"
                                  className="notification-read-btn"
                                  onClick={() => markNotificationRead(item.id)}
                                >
                                  标记已读
                                </button>
                              )}
                              <button
                                type="button"
                                className="notification-jump-btn"
                                onClick={() => handleJump(item)}
                              >
                                前往{jumpLabel(item.tab)}
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {group.kind === 'subscription' && (
                  <div className="notification-subscribe">
                    <p className="notification-subscribe-title">订阅条件（只保存在本机浏览器）</p>
                    <div className="notification-subscribe-row">
                      <select
                        className="notification-subscribe-select"
                        aria-label="订阅城市"
                        value={draftCity}
                        onChange={(event) => setDraftCity(event.target.value)}
                      >
                        <option value="">不限城市</option>
                        {options.cities.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                      <select
                        className="notification-subscribe-select"
                        aria-label="订阅方向"
                        value={draftDirection}
                        onChange={(event) => setDraftDirection(event.target.value)}
                      >
                        <option value="">不限方向</option>
                        {options.directions.map((direction) => (
                          <option key={direction} value={direction}>
                            {direction}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="notification-subscribe-btn"
                        disabled={!canSubscribe}
                        onClick={handleSubscribe}
                      >
                        添加订阅
                      </button>
                    </div>
                    {options.cities.length === 0 && options.directions.length === 0 && (
                      <p className="notification-subscribe-hint">
                        岗位目录暂不可用，暂时无法创建订阅条件。
                      </p>
                    )}

                    {snapshot.subscriptions.length > 0 && (
                      <ul className="notification-sub-list">
                        {snapshot.subscriptions.map((subscription) => (
                          <li className="notification-sub-chip" key={subscription.id}>
                            <span>{describeSubscription(subscription)}</span>
                            <button
                              type="button"
                              className="notification-sub-remove"
                              aria-label={`取消订阅 ${describeSubscription(subscription)}`}
                              onClick={() => removeNotificationSubscription(subscription.id)}
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </section>
            ))}
        </div>
      </section>
    </div>
  );
}
