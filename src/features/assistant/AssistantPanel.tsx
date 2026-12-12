// S11 循岗助手浮层面板：消息流 + 快捷指令 + 输入框，fixed 定位不占文档流。
// 纪律：
// 1. 会话只活在 useReducer 内存态，刷新即失；唯一持久化是两个提示偏好 key（经外壳回调写入）。
// 2. 所有跳转走外壳注入的 onNavigate(tabKey, payload?)，本组件不持有任何视图状态。
// 3. 滚动只发生在消息容器内部，不调用 window.scrollTo/scrollIntoView，页面 scrollY 恒不变。
// 4. S42：模型设置（Base URL / Key / 模型名）只存 sessionStorage，关标签即失效；
//    Key 输入框为 password 且不回显，回答区固定标注「AI 生成，仅供参考」。
import { useEffect, useReducer, useRef, useState } from 'react';
import { findNavSubItem } from '@/app/navConfig';
import type { TabKey } from '@/app/navConfig';
import type { AssistantCard, AssistantMessage } from '@/types';
import { ASSISTANT_QUICK_COMMANDS, resolveUserMessage } from './assistantActions';
import {
  ASSISTANT_MODEL_DEFAULTS,
  createAnswerMessage,
  isAnswerMessage,
  isModelConfigured,
  validateModelSettings,
} from './assistantModel';
import type { AssistantAnswerMessage, AssistantModelSettings } from './assistantModel';
import {
  clearStoredModelSettings,
  persistModelSettings,
  readStoredModelSettings,
} from './modelSettings';
import {
  assistantReducer,
  createAssistantCardMessage,
  createErrorMessage,
  createInitialChatState,
  createPendingMessage,
  createUserMessage,
} from './assistantReducer';
// S44 免费额度：只在拿到真实模型回答时计 1 次，未配置 Key 的内置规则链路不计数
import { QUOTA_LOCAL_NOTICE, countsAgainstQuota } from '@/features/quota/quotaModel';
import { recordQuotaUse } from '@/features/quota/quotaStore';
import { useQuotaSnapshot } from '@/features/quota/useQuota';

interface AssistantPanelProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: TabKey, payload?: Record<string, unknown>) => void;
  /** 首次发送后由外壳写入 firstOpenDone 并隐藏提示气泡 */
  onFirstSend: () => void;
}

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
      离线快照 · 规则生成
    </span>
  );
}

/** AI 回答卡：固定标注来源与「AI 生成，仅供参考」，不替代任何证据链评分 */
function AnswerView({ message }: { message: AssistantAnswerMessage }) {
  return (
    <div className="assistant-answer-card">
      <div className="assistant-answer-head">
        <span className="assistant-answer-title">模型回答</span>
        <span className="assistant-answer-badge" role="status">
          {message.ai.notice}
        </span>
      </div>
      <p className="assistant-answer-body">{message.text}</p>
      <p className="assistant-answer-source">
        来源：{message.ai.provider} · {message.ai.model}；评分与证据链仍以规则引擎为准。
      </p>
    </div>
  );
}

interface ModelSettingsFormProps {
  settings: AssistantModelSettings;
  onSave: (settings: AssistantModelSettings) => void;
  onClear: () => void;
  onClose: () => void;
}

const MODEL_FIELDS: Array<{
  key: keyof AssistantModelSettings;
  label: string;
  placeholder: string;
  type: 'text' | 'password';
}> = [
  {
    key: 'baseUrl',
    label: 'Base URL',
    placeholder: ASSISTANT_MODEL_DEFAULTS.baseUrl,
    type: 'text',
  },
  {
    key: 'model',
    label: '模型名',
    placeholder: ASSISTANT_MODEL_DEFAULTS.model,
    type: 'text',
  },
  {
    key: 'apiKey',
    label: 'API Key',
    placeholder: 'sk-...（只存本标签页）',
    type: 'password',
  },
];

/** 模型设置表单：Key 只进 sessionStorage，提交前先做纯函数校验，错误文案不含 Key 片段 */
function ModelSettingsForm({ settings, onSave, onClear, onClose }: ModelSettingsFormProps) {
  const [draft, setDraft] = useState<AssistantModelSettings>(settings);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="assistant-model-form"
      onSubmit={(event) => {
        event.preventDefault();
        const message = validateModelSettings(draft);
        if (message) {
          setError(message);
          return;
        }
        setError(null);
        onSave(draft);
      }}
    >
      <p className="assistant-model-hint">
        填入你自己的 OpenAI 兼容模型服务。Key 只存本标签页 sessionStorage，关闭标签即失效，
        不写磁盘、不进日志；未填写时助手仍按内置规则回答。
      </p>

      {MODEL_FIELDS.map((field) => (
        <label key={field.key} className="assistant-model-field">
          <span className="assistant-model-label">{field.label}</span>
          <input
            className="assistant-model-input"
            type={field.type}
            value={draft[field.key]}
            placeholder={field.placeholder}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              const value = event.target.value;
              setDraft((prev) => ({ ...prev, [field.key]: value }));
            }}
          />
        </label>
      ))}

      {error && (
        <p className="assistant-model-error" role="alert">
          {error}
        </p>
      )}

      <div className="assistant-model-actions">
        <button type="submit" className="assistant-model-save">
          保存
        </button>
        <button
          type="button"
          className="assistant-model-clear"
          onClick={() => {
            setDraft({ baseUrl: '', apiKey: '', model: '' });
            setError(null);
            onClear();
          }}
        >
          清除 Key
        </button>
        <button type="button" className="assistant-model-cancel" onClick={onClose}>
          收起
        </button>
      </div>
    </form>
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
  // S42：模型设置只存活于本标签页 sessionStorage + 当前内存态，从不写 localStorage
  const [modelSettings, setModelSettings] = useState<AssistantModelSettings>(() =>
    readStoredModelSettings(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const idRef = useRef(0);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modelReady = isModelConfigured(modelSettings);
  // S44 免费额度：只读本机计数，额度用尽仅提示、不阻断任何既有指令
  const quota = useQuotaSnapshot();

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
      const resolution = await resolveUserMessage(text, { modelSettings });
      // S44：只有真正拿到模型回答才计 1 次；规则卡片、未配置 Key、失败重试均不计数
      if (countsAgainstQuota(resolution.kind)) {
        recordQuotaUse();
      }
      const message =
        resolution.kind === 'answer'
          ? createAnswerMessage(resolution.answer, resolution.meta, nextId(), Date.now())
          : createAssistantCardMessage(resolution.card, nextId(), Date.now());
      dispatch({ type: 'resolve_pending', pendingId, message });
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
            <p>
              {modelReady ? '规则分析 + 自填模型 · 演示数据均为虚构' : '确定性规则助手 · 演示数据均为虚构'}
            </p>
          </div>
          <div className="assistant-panel-head-actions">
            <button
              type="button"
              className="assistant-model-entry"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((value) => !value)}
            >
              <span
                className={['assistant-model-dot', modelReady ? 'assistant-model-dot-on' : '']
                  .join(' ')
                  .trim()}
                aria-hidden="true"
              />
              模型设置{modelReady ? ' · 已配置' : ' · 未配置'}
            </button>
            <button type="button" className="assistant-panel-close" aria-label="关闭循岗助手" onClick={onClose}>
              ×
            </button>
          </div>
        </header>

        {/* S44 免费额度：用尽只在 AI 入口提示，不锁功能、不改既有链路 */}
        {quota.exhausted && (
          <div className="assistant-quota-banner" role="status">
            <span className="assistant-quota-banner-title">
              免费额度已用完（{quota.usageText}）
            </span>
            <span className="assistant-quota-banner-text">
              这里只做提示，不影响任何功能：不填 Key 的内置规则指令照常可用，已配置的模型问答也不会被拦。
              {QUOTA_LOCAL_NOTICE}，也可在「我的数据」清除本机数据后归零。
            </span>
          </div>
        )}

        {settingsOpen && (
          <ModelSettingsForm
            settings={modelSettings}
            onSave={(next) => {
              setModelSettings(persistModelSettings(next));
              setSettingsOpen(false);
            }}
            onClear={() => {
              clearStoredModelSettings();
              setModelSettings({ baseUrl: '', apiKey: '', model: '' });
            }}
            onClose={() => setSettingsOpen(false)}
          />
        )}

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
            if (isAnswerMessage(message)) {
              return <AnswerView key={message.id} message={message} />;
            }
            return (
              <div key={message.id} className="assistant-bubble-assistant">
                {message.text}
              </div>
            );
          })}
        </div>

        <div className="assistant-quick-commands">
          {ASSISTANT_QUICK_COMMANDS.map((item) => (
            <button
              key={item.label}
              type="button"
              className="assistant-quick-chip"
              title={item.command}
              disabled={state.pending}
              onClick={() => submit(item.command)}
            >
              {item.label}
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
