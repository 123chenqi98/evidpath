import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApplicationStatus, ApplicationView } from '@/types';
import {
  ApiError,
  deleteApplicationRecord,
  fetchApplications,
  patchApplicationStatus,
  resetDemoData,
} from '@/lib/api';
import { ApplicationCard } from './ApplicationCard';
import { nextPrimaryStatus, STATUS_ORDER } from './transitions';

interface ApplicationBoardProps {
  /** 游客模式触发时传入的时间戳信号：变化后平滑滚动到看板入口，不跳页面 */
  scrollSignal?: number;
}

export function ApplicationBoard({ scrollSignal }: ApplicationBoardProps) {
  const [items, setItems] = useState<ApplicationView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boardRef = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    try {
      const body = await fetchApplications();
      setItems(body.items);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '投递记录加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 游客入口滚动：同页平滑滚动，无路由跳转、无全屏刷新
  useEffect(() => {
    if (scrollSignal === undefined) return;
    boardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [scrollSignal]);

  async function runAction(action: () => Promise<unknown>) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      await load();
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  function handleAdvance(item: ApplicationView) {
    const target = nextPrimaryStatus(item.status);
    if (!target) return;
    void runAction(() => patchApplicationStatus(item.id, target));
  }

  function handleTransition(item: ApplicationView, status: ApplicationStatus) {
    void runAction(() => patchApplicationStatus(item.id, status));
  }

  function handleDelete(item: ApplicationView) {
    if (!window.confirm(`确认删除投递记录 ${item.id}（${item.job.title ?? item.jobId}）？`)) return;
    void runAction(() => deleteApplicationRecord(item.id));
  }

  async function handleReset() {
    if (!window.confirm('一键重置将把全部投递记录恢复为虚构演示种子数据，确认继续？')) return;
    setBusy(true);
    setActionError(null);
    try {
      await resetDemoData();
      await load(); // 原地刷新：列表区 min-height 锁定，重置前后零滚动跳动
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '重置失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="application-board" ref={boardRef}>
      <div className="board-head">
        <div>
          <h2>投递看板</h2>
          <p>本地状态机驱动：七态流转确定性校验，服务端内存态、重启即回演示种子</p>
        </div>
        <div className="board-head-right">
          <span className="board-count">共 {items.length} 条</span>
          <button type="button" className="board-reset-btn" disabled={busy} onClick={handleReset}>
            一键重置演示数据
          </button>
        </div>
      </div>

      {actionError && (
        <div className="board-alert" role="alert">
          {actionError}
        </div>
      )}

      {/* min-height 锁定列表区：加载/重置/流转前后盒高不塌陷，杜绝滚动跳动 */}
      <div className="kanban-grid" aria-busy={busy}>
        {STATUS_ORDER.map((status) => {
          const columnItems = items.filter((item) => item.status === status);
          return (
            <div key={status} className="kanban-col">
              <div className="kanban-col-head">
                <span className="kanban-col-name">{status}</span>
                <span className="kanban-col-count">{columnItems.length}</span>
              </div>
              <div className="kanban-col-body">
                {loading ? (
                  <div className="kanban-col-empty">加载中…</div>
                ) : error ? (
                  <div className="kanban-col-empty kanban-col-error">{error}</div>
                ) : columnItems.length === 0 ? (
                  <div className="kanban-col-empty">暂无记录</div>
                ) : (
                  columnItems.map((item) => (
                    <ApplicationCard
                      key={item.id}
                      item={item}
                      busy={busy}
                      onAdvance={handleAdvance}
                      onTransition={handleTransition}
                      onDelete={handleDelete}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
