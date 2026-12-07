import { useEffect, useState } from 'react';
import type { ApplicationStatus, ApplicationView } from '@/types';
import { isTerminal, nextPrimaryStatus, STATUS_TRANSITIONS } from './transitions';

interface ApplicationCardProps {
  item: ApplicationView;
  busy: boolean;
  onAdvance: (item: ApplicationView) => void;
  onTransition: (item: ApplicationView, status: ApplicationStatus) => void;
  onDelete: (item: ApplicationView) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ApplicationCard({ item, busy, onAdvance, onTransition, onDelete }: ApplicationCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const terminal = isTerminal(item.status);
  const primary = nextPrimaryStatus(item.status);
  const legalTargets = STATUS_TRANSITIONS[item.status];

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const menuItem = (target: ApplicationStatus, label: string) => {
    const allowed = legalTargets.includes(target);
    return (
      <button
        type="button"
        className="app-card-menu-item"
        disabled={!allowed || busy}
        aria-disabled={!allowed || busy}
        title={allowed ? `流转到「${target}」` : `当前态「${item.status}」不能变更为「${target}」`}
        onClick={() => {
          if (!allowed || busy) return;
          setMenuOpen(false);
          onTransition(item, target);
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <article className="app-card">
      <div className="app-card-head">
        <h4 className="app-card-title" title={item.job.title ?? item.jobId}>
          {item.job.title ?? item.jobId}
        </h4>
        {item.job.decision && (
          <span className={`decision-badge decision-${item.job.decision}`}>{item.job.decision}</span>
        )}
      </div>

      <div className="app-card-meta">
        <span>{item.job.city ?? '城市未标注'}</span>
        <span aria-hidden="true">·</span>
        <span>{item.id}</span>
      </div>

      {item.note && <p className="app-card-note">{item.note}</p>}

      <p className="app-card-time">更新于 {formatTime(item.updatedAt)}</p>

      {!terminal && (
        <div className="app-card-actions">
          <button
            type="button"
            className="app-card-advance"
            disabled={busy || primary === null}
            onClick={() => primary && onAdvance(item)}
          >
            推进到{primary}
          </button>
          <div className="app-card-menu-wrap">
            <button
              type="button"
              className="app-card-menu-trigger"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              disabled={busy}
              onClick={() => setMenuOpen((open) => !open)}
            >
              关闭/拒绝
            </button>
            {menuOpen && (
              <>
                {/* 透明遮罩承接外部点击关闭，不改动页面布局 */}
                <button
                  type="button"
                  className="app-card-menu-backdrop"
                  aria-label="关闭菜单"
                  tabIndex={-1}
                  onClick={() => setMenuOpen(false)}
                />
                <div className="app-card-menu" role="menu">
                  {menuItem('已拒绝', '标记为已拒绝')}
                  {menuItem('已关闭', '关闭该投递')}
                  <div className="app-card-menu-divider" />
                  <button
                    type="button"
                    className="app-card-menu-item app-card-menu-danger"
                    disabled={busy}
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete(item);
                    }}
                  >
                    删除记录
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
