// S59 投递追踪条目卡：左侧状态色条 + 状态徽标 + 公司/岗位 + 可点下一步 + 更新时间 + 展开详情。
// 纪律：
// 1. 默认只渲染公司/岗位、状态、下一步、更新时间；记录 ID、完整备注、七态时间线收进「展开详情」。
// 2. 写操作逻辑不变：transitions 纯函数预判、busy 禁用、window.confirm 删除在 Board 层、409 由 actionError 承接。
// 3. 时间线只渲染 trackingModel.deriveTimeline 的 reached/current/pending 与 appliedAt/updatedAt 两个真实时间。
// 4. 状态色只复用 verdict-* 既有语义类（由 statusTone 统一映射），本文件不出现任何新色值。
import { useEffect, useState } from 'react';
import type { ApplicationStatus } from '@/types';
import { STATUS_TRANSITIONS } from './transitions';
import { deriveTimeline, statusTone, type TrackingEntry } from './trackingModel';

interface EntryActionProps {
  entry: TrackingEntry;
  busy: boolean;
  onAdvance: (entry: TrackingEntry) => void;
  onTransition: (entry: TrackingEntry, status: ApplicationStatus) => void;
}

interface TrackingEntryCardProps extends EntryActionProps {
  onDelete: (entry: TrackingEntry) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

interface TransitionMenuProps {
  entry: TrackingEntry;
  busy: boolean;
  onTransition: (entry: TrackingEntry, status: ApplicationStatus) => void;
  onDelete?: (entry: TrackingEntry) => void;
}

/** 关闭/拒绝菜单：终态记录只剩删除项，触发按钮文案随之收敛为「更多」 */
function TransitionMenu({ entry, busy, onTransition, onDelete }: TransitionMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const legalTargets = STATUS_TRANSITIONS[entry.status] ?? [];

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
        title={allowed ? `流转到「${target}」` : `当前态「${entry.status}」不能变更为「${target}」`}
        onClick={() => {
          if (!allowed || busy) return;
          setMenuOpen(false);
          onTransition(entry, target);
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="app-card-menu-wrap">
      <button
        type="button"
        className="app-card-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        disabled={busy}
        onClick={() => setMenuOpen((open) => !open)}
      >
        {entry.terminal ? '更多' : '关闭/拒绝'}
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
            {onDelete && (
              <>
                <div className="app-card-menu-divider" />
                <button
                  type="button"
                  className="app-card-menu-item app-card-menu-danger"
                  disabled={busy}
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(entry);
                  }}
                >
                  删除记录
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** 行内展开的七态时间线：只渲染推导态与两个真实时间，容器 overflow-anchor 保证 scrollY 零位移 */
function TimelineView({ entry }: { entry: TrackingEntry & { updatedAt: string } }) {
  const timeline = deriveTimeline(entry);

  return (
    <div className="track-timeline">
      <ol className="track-timeline-nodes">
        {timeline.nodes.map((node) => (
          <li key={node.status} className={`track-timeline-node is-${node.state}`}>
            <span className="track-timeline-status">{node.status}</span>
            <span className="track-timeline-state">
              {node.state === 'current' ? '当前态' : node.state === 'reached' ? '已到达' : '待到达'}
            </span>
            {node.timestamp !== null && <span className="track-timeline-time">{formatTime(node.timestamp)}</span>}
          </li>
        ))}
      </ol>
      {timeline.terminalBranch && (
        <div className="track-terminal-branch">
          <span
            className={
              timeline.terminalBranch.status === '已拒绝'
                ? 'track-terminal-pill is-rejected'
                : 'track-terminal-pill is-closed'
            }
          >
            {timeline.terminalBranch.status}
          </span>
          <span className="track-terminal-time">更新于 {formatTime(timeline.terminalBranch.at)}</span>
        </div>
      )}
    </div>
  );
}

/** 展开详情：两列定义列表 + 完整备注 + 七态时间线（默认全部折叠） */
function EntryDetail({ entry }: { entry: TrackingEntry }) {
  return (
    <div className="track-entry-detail">
      <dl className="track-detail-list">
        <div className="track-detail-row">
          <dt>记录 ID</dt>
          <dd className="track-detail-token">{entry.id}</dd>
        </div>
        <div className="track-detail-row">
          <dt>岗位 ID</dt>
          <dd className="track-detail-token">{entry.jobId}</dd>
        </div>
        <div className="track-detail-row">
          <dt>投递时间</dt>
          <dd>{entry.appliedAt ? formatTime(entry.appliedAt) : '—'}</dd>
        </div>
        <div className="track-detail-row">
          <dt>更新时间</dt>
          <dd>{entry.updatedAt ? formatTime(entry.updatedAt) : '—'}</dd>
        </div>
        {entry.resumeVersionName && (
          <div className="track-detail-row">
            <dt>简历版本</dt>
            <dd>{entry.resumeVersionName}</dd>
          </div>
        )}
        {entry.decision && (
          <div className="track-detail-row">
            <dt>匹配决策</dt>
            <dd>
              <span className={`decision-badge decision-${entry.decision}`}>{entry.decision}</span>
            </dd>
          </div>
        )}
      </dl>
      <div className="track-detail-note">
        <span className="track-detail-note-label">完整备注</span>
        <p className="track-detail-note-text">{entry.note || '（无备注）'}</p>
      </div>
      {entry.updatedAt !== null && <TimelineView entry={{ ...entry, updatedAt: entry.updatedAt }} />}
    </div>
  );
}

export function TrackingEntryCard({ entry, busy, onAdvance, onTransition, onDelete }: TrackingEntryCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className={entry.terminal ? 'track-entry is-ended' : 'track-entry'}>
      <span className={`track-entry-bar is-${statusTone(entry.status)}`} aria-hidden="true" />
      <div className="track-entry-main">
        <p className="track-entry-title">
          {entry.company && <span className="track-entry-company">{entry.company}</span>}
          <span className="track-entry-job">{entry.title ?? entry.jobId}</span>
          <span className={`verdict-pill verdict-${statusTone(entry.status)}`}>{entry.status}</span>
        </p>
        <p className="track-entry-next-line">
          {entry.actionable && entry.nextStatus
            ? `下一步：${entry.nextStatus}`
            : '该投递已进入终态，无需再推进'}
        </p>
      </div>
      <div className="track-entry-actions">
        {entry.actionable && entry.nextStatus ? (
          <button
            type="button"
            className="app-card-advance"
            disabled={busy}
            onClick={() => onAdvance(entry)}
          >
            推进到{entry.nextStatus}
          </button>
        ) : (
          <span className="track-entry-ended">已结束</span>
        )}
        <TransitionMenu entry={entry} busy={busy} onTransition={onTransition} onDelete={onDelete} />
      </div>
      <div className="track-entry-side">
        <span className="track-entry-time">
          {entry.updatedAt ? `更新于 ${formatTime(entry.updatedAt)}` : ''}
        </span>
        <button
          type="button"
          className="dashboard-evidence-toggle track-entry-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          {expanded ? '收起' : '详情'}
          <span className={expanded ? 'evidence-caret evidence-caret-open' : 'evidence-caret'}>▾</span>
        </button>
      </div>
      {expanded && <EntryDetail entry={entry} />}
    </article>
  );
}
