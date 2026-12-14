// S19 投递追踪表格行组件：ApplicationRow（七态表格行 + 行内操作菜单 + 时间线展开）
// 与 TodoActionCell（行内待办的主推进 + 关闭/拒绝菜单，不含删除）。
// 纪律：
// 1. 写操作逻辑与 S5 原卡片完全一致：transitions.ts 预判置灰、busy 禁用、window.confirm 删除在 Board 层、409 由 actionError 承接。
// 2. 时间线只渲染 trackingModel.deriveTimeline 的 reached/current/pending 与 appliedAt/updatedAt 两个真实时间，不伪造时间戳。
// 3. 菜单类名继续复用 .app-card-menu*，表格/徽标/时间线开关复用 dashboard 既有类，新增样式统一 .track-* 前缀。
import { useEffect, useState } from 'react';
import type { ApplicationStatus, ApplicationView } from '@/types';
import { isTerminal, nextPrimaryStatus, STATUS_TRANSITIONS } from './transitions';
import { deriveTimeline } from './trackingModel';

interface RowActionProps {
  item: ApplicationView;
  busy: boolean;
  onAdvance: (item: ApplicationView) => void;
  onTransition: (item: ApplicationView, status: ApplicationStatus) => void;
}

interface ApplicationRowProps extends RowActionProps {
  onDelete: (item: ApplicationView) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 当前态徽标：只复用既有 verdict-pill 语义色，不新增色值 */
function statusPillClass(status: ApplicationStatus): string {
  switch (status) {
    case 'Offer':
      return 'verdict-pill verdict-pass';
    case '已拒绝':
      return 'verdict-pill verdict-fail';
    case '已关闭':
      return 'verdict-pill verdict-miss';
    default:
      return 'verdict-pill verdict-partial';
  }
}

interface TransitionMenuProps {
  item: ApplicationView;
  busy: boolean;
  onTransition: (item: ApplicationView, status: ApplicationStatus) => void;
  /** 传入时渲染分割线与删除记录项；行内待办不传，保持只做流转 */
  onDelete?: (item: ApplicationView) => void;
}

function TransitionMenu({ item, busy, onTransition, onDelete }: TransitionMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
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
            {onDelete && (
              <>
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
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** 主推进按钮 + 关闭/拒绝菜单；终态记录只渲染菜单（删除项按需出现） */
function ActionButtons({
  item,
  busy,
  onAdvance,
  onTransition,
  onDelete,
}: RowActionProps & { onDelete?: (item: ApplicationView) => void }) {
  const terminal = isTerminal(item.status);
  const primary = nextPrimaryStatus(item.status);

  return (
    <div className="app-card-actions">
      {!terminal && (
        <button
          type="button"
          className="app-card-advance"
          disabled={busy || primary === null}
          onClick={() => primary && onAdvance(item)}
        >
          推进到{primary}
        </button>
      )}
      <TransitionMenu item={item} busy={busy} onTransition={onTransition} onDelete={onDelete} />
    </div>
  );
}

/** 行内待办表格的操作单元：只做主推进与关闭/拒绝，不提供删除 */
export function TodoActionCell({ item, busy, onAdvance, onTransition }: RowActionProps) {
  return <ActionButtons item={item} busy={busy} onAdvance={onAdvance} onTransition={onTransition} />;
}

/** 行内展开的记录时间线：只渲染推导态与两个真实时间，容器 overflow-anchor 保证 scrollY 零位移 */
function TimelineView({ item }: { item: ApplicationView }) {
  const timeline = deriveTimeline(item);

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

export function ApplicationRow({ item, busy, onAdvance, onTransition, onDelete }: ApplicationRowProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <>
      <tr className="track-row">
        <th scope="row" className="dashboard-cell-token track-cell-id">
          {item.id}
        </th>
        <td>
          <div className="track-cell-job">
            <span className="dashboard-todo-title">{item.job.title ?? item.jobId}</span>
            <span className="compare-table-sub dashboard-cell-token">{item.jobId}</span>
            {item.job.company && <span className="compare-table-sub">{item.job.company}</span>}
            {item.job.decision && (
              <span className={`decision-badge decision-${item.job.decision}`}>{item.job.decision}</span>
            )}
            {item.resumeVersion?.name && (
              <span className="track-resume-tag">简历版本：{item.resumeVersion.name}</span>
            )}
          </div>
        </td>
        <td>
          <span className={statusPillClass(item.status)}>{item.status}</span>
        </td>
        <td className="dashboard-cell-note">
          {item.note || <span className="compare-cell-empty">—</span>}
        </td>
        <td className="track-cell-time">
          {item.appliedAt ? formatTime(item.appliedAt) : <span className="compare-cell-empty">—</span>}
        </td>
        <td className="track-cell-time">{formatTime(item.updatedAt)}</td>
        <td>
          <div className="track-row-actions">
            <ActionButtons
              item={item}
              busy={busy}
              onAdvance={onAdvance}
              onTransition={onTransition}
              onDelete={onDelete}
            />
            <button
              type="button"
              className="dashboard-evidence-toggle track-timeline-toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? '收起时间线' : '时间线'}
              <span className={expanded ? 'evidence-caret evidence-caret-open' : 'evidence-caret'}>▾</span>
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="track-timeline-row">
          <td colSpan={7}>
            <TimelineView item={item} />
          </td>
        </tr>
      )}
    </>
  );
}
