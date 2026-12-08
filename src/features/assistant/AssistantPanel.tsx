// S11 循岗助手浮层面板：消息流 + 快捷指令 + 输入框，fixed 定位不占文档流。
// 纪律：
// 1. 会话只活在 useReducer 内存态，刷新即失；唯一持久化是两个提示偏好 key（经外壳回调写入）。
// 2. 所有跳转走外壳注入的 onNavigate(tabKey, payload?)，本组件不持有任何视图状态。
// 3. 滚动只发生在消息容器内部，不调用 window.scrollTo/scrollIntoView，页面 scrollY 恒不变。
import { useEffect, useReducer, useRef, useState } from 'react';
import { findNavSubItem } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import type { AssistantCard, AssistantMessage } from '@/types';
import { resolveUserMessage } from './assistantActions';
import {
  assistantReducer,
  createAssistantCardMessage,
  createErrorMessage,
  createInitialChatState,
  createPendingMessage,
  createUserMessage,
} from './assistantReducer';

interface AssistantPanelProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: TabKey, payload?: Record<string, unknown>) => void;
  /** 首次发送后由外壳写入 firstOpenDone 并隐藏提示气泡 */
  onFirstSend: () => void;
}

const QUICK_COMMANDS = ['帮助', '找岗位', '查进度'];
const TEXTAEA_MAX_HEIGHT = 96;

function navButtonLabel(tab: TabKey): string {
  const item = findNavSubItem(tab);
  return item ? `查看${item.label}` : '前往查看';
}

function ErrorCardView({
  message,
  onRetry,
  disabled,
}: {
  message: AssistantMessage;
  onRetry: (text: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="assistant-error-card" role="alert">
      <p className="assistant-error-text">{message.text}</p>
      <button
        type="button"
        className="assistant-retry-btn"
        disabled={disabled}
        onClick={() => message.retryText && onRetry(message.retryText)}
      >
        重试
      </button>
    </div>
  );
}

function DegradedBadge() {
  return (
    <span className="assistant-badge" role="status">
      离线分析快照
    </span>
  );
}

function SuggestionList({
  suggestions,
  onPick,
  disabled,
}: {
  suggestions: string[];
  onPick: (text: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="assistant-suggestions">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          className="assistant-suggestion-chip"
          disabled={disabled}
          onClick={() => onPick(suggestion)}
        >
          {suggestion}
        </button>
      ))}
    </div>
  );
}

function CardView({
  card,
  onNavigate,
  onPickSuggestion,
  disabled,
}: {
  card: AssistantCard;
  onNavigate: AssistantPanelProps['onNavigate'];
  onPickSuggestion: (text: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="assistant-card">
      <div className="assistant-card-head">
        <span className="assistant-card-title">循岗助手</span>
        {card.degraded === true && <DegradedBadge />}
      </div>

      <p className="assistant-card-text">{card.text}</p>

      {card.kind === 'jobs' && card.jobs && card.jobs.length > 0 && (
        <ul className="assistant-job-list">
          {card.jobs.map((job) => (
            <li key={job.id} className="assistant-job-item">
              <span className="assistant-job-id">{job.id}</span>
              <span className="assistant-job-main">
                <strong>{job.title}</strong>
                <span>
                  {job.company} · {job.city} · {job.direction}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {card.kind === 'match' && card.match && (
        <dl className="assistant-match-grid">
          <div>
            <dt>总分</dt>
            <dd className="assistant-num">{card.match.item.totalScore}</dd>
          </div>
          <div>
            <dt>决策档</dt>
            <dd>{card.match.item.decision}</dd>
          </div>
          <div>
            <dt>风险标签</dt>
            <dd>{card.match.item.riskTags.length > 0 ? card.match.item.riskTags.join('、') : '无'}</dd>
          </div>
        </dl>
      )}

      {card.kind === 'compare' && card.comparison && (
        <ol className="assistant-rank-list">
          {card.comparison.item.ranking.map((row) => (
            <li key={row.jobId} className="assistant-rank-item">
              <span className="assistant-rank-no assistant-num">{row.rank}</span>
              <span className="assistant-job-id">{row.jobId}</span>
              <span className="assistant-num">{row.totalScore} 分</span>
              <span>{row.decision}</span>
            </li>
          ))}
        </ol>
      )}

      {card.kind === 'progress' && card.dashboard && (
        <ul className="assistant-funnel-list">
          {card.dashboard.item.funnel.stages.map((stage) => (
            <li key={stage.status} className="assistant-funnel-item">
              <span>{stage.status}</span>
              <span className="assistant-num">{stage.count}</span>
            </li>
          ))}
        </ul>
      )}

      {card.suggestions && card.suggestions.length > 0 && (
        <SuggestionList suggestions={card.suggestions} onPick={onPickSuggestion} disabled={disabled} />
      )}

      {card.nav && (
        <button
          type="button"
          className="assistant-nav-btn"
          onClick={() => card.nav && onNavigate(card.nav.tab, card.nav.payload)}
        >
          {navButtonLabel(card.nav.tab)}
        </button>
      )}
    </div>
  );
}

export function AssistantPanel({ open, onClose, onNavigate, onFirstSend }: AssistantPanelProps) {
  const [state, dispatch] = useReducer(assistantReducer, undefined, createInitialChatState);
  const [draft, setDraft] = useState('');
  const idRef = useRef(0);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function nextId(): string {
    idRef.current += 1;
    return `assistant-msg-${idRef.current}`;
  }

  // 新消息仅滚动内部容器，绝不触碰 window 滚动
  useEffect(() => {
    const container = messagesRef.current;
    if (container) container.scrollTop = container.scrollHeight;
  }, [state.messages]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  function autoGrow() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, TEXTAEA_MAX_HEIGHT)}px`;
  }

  async function runRequest(text: string, replaceMessageId?: string) {
    const pendingId = nextId();
    const pending = createPendingMessage(pendingId, Date.now());
    if (replaceMessageId) {
      dispatch({ type: 'retry_message', messageId: replaceMessageId, pending });
    } else {
      dispatch({ type: 'add_pending', message: pending });
    }

    try {
      const card = await resolveUserMessage(text);
      dispatch({
        type: 'resolve_pending',
        pendingId,
        message: createAssistantCardMessage(card, nextId(), Date.now()),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '请求失败，请稍后重试';
      dispatch({
        type: 'fail_pending',
        pendingId,
        message: createErrorMessage(message, text, nextId(), Date.now()),
      });
    }
  }

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || state.pending) return;
    onFirstSend();
    dispatch({ type: 'add_user_message', message: createUserMessage(trimmed, nextId(), Date.now()) });
    setDraft('');
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) el.style.height = 'auto';
    });
    void runRequest(trimmed);
  }

  function retry(text: string, errorMessageId: string) {
    if (state.pending) return;
    void runRequest(text, errorMessageId);
  }

  return (
    <>
      <div
        className={['assistant-backdrop', open ? 'assistant-backdrop-open' : ''].join(' ').trim()}
        onClick={onClose}
        aria-hidden="true"
      />
      <section
        className={['assistant-panel', open ? 'assistant-panel-open' : ''].join(' ').trim()}
        role="dialog"
        aria-label="循岗助手"
        aria-hidden={!open}
      >
        <header className="assistant-panel-head">
          <div>
            <h2>循岗助手</h2>
            <p>确定性规则助手 · 演示数据均为虚构</p>
          </div>
          <button type="button" className="assistant-panel-close" aria-label="关闭循岗助手" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="assistant-messages" ref={messagesRef}>
          {state.messages.length === 0 && (
            <div className="assistant-welcome">
              <p>你好，我是循岗助手。可以试试下面的快捷指令，或直接输入岗位 id（如 JOB-001）查询。</p>
            </div>
          )}
          {state.messages.map((message) => {
            if (message.role === 'user') {
              return (
                <div key={message.id} className="assistant-bubble-user">
                  {message.text}
                </div>
              );
            }
            if (message.kind === 'pending') {
              return (
                <div key={message.id} className="assistant-bubble-assistant assistant-pending">
                  {message.text}
                </div>
              );
            }
            if (message.kind === 'error') {
              return (
                <ErrorCardView
                  key={message.id}
                  message={message}
                  disabled={state.pending}
                  onRetry={(text) => retry(text, message.id)}
                />
              );
            }
            if (message.kind === 'action' && message.card) {
              return (
                <CardView
                  key={message.id}
                  card={message.card}
                  onNavigate={onNavigate}
                  onPickSuggestion={submit}
                  disabled={state.pending}
                />
              );
            }
            return (
              <div key={message.id} className="assistant-bubble-assistant">
                {message.text}
              </div>
            );
          })}
        </div>

        <div className="assistant-quick-commands">
          {QUICK_COMMANDS.map((command) => (
            <button
              key={command}
              type="button"
              className="assistant-quick-chip"
              disabled={state.pending}
              onClick={() => submit(command)}
            >
              {command}
            </button>
          ))}
        </div>

        <form
          className="assistant-input-bar"
          onSubmit={(event) => {
            event.preventDefault();
            submit(draft);
          }}
        >
          <textarea
            ref={textareaRef}
            className="assistant-input"
            rows={1}
            value={draft}
            placeholder="输入指令，例如：JOB-001 匹配评分"
            onChange={(event) => {
              setDraft(event.target.value);
              autoGrow();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                submit(draft);
              }
            }}
          />
          <button type="submit" className="assistant-send-btn" disabled={state.pending || draft.trim().length === 0}>
            发送
          </button>
        </form>
      </section>
    </>
  );
}
