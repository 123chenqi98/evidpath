// S11 助手会话 reducer：消息数组的纯状态机，node 环境可单测。
// 纪律：
// 1. 不访问 DOM/fetch/localStorage；id 与时间戳由调用方注入，保证纯函数可重放。
// 2. 所有更新不可变：返回新 state 与新 messages 数组，永不原地修改。
// 3. 聊天记录只活在内存（useReducer），刷新即失，本模块不提供任何持久化。
import type { AssistantCard, AssistantChatState, AssistantMessage } from '@/types';

export type AssistantAction =
  | { type: 'add_user_message'; message: AssistantMessage }
  | { type: 'add_pending'; message: AssistantMessage }
  | { type: 'resolve_pending'; pendingId: string; message: AssistantMessage }
  | { type: 'fail_pending'; pendingId: string; message: AssistantMessage }
  | { type: 'retry_message'; messageId: string; pending: AssistantMessage }
  | { type: 'reset' };

export function createInitialChatState(): AssistantChatState {
  return { messages: [], pending: false };
}

/* ------------------------------ 消息工厂（纯函数，依赖注入 id/时间） ------------------------------ */

export function createUserMessage(text: string, id: string, now: number): AssistantMessage {
  return { id, role: 'user', kind: 'text', text, createdAt: now };
}

export function createPendingMessage(id: string, now: number): AssistantMessage {
  return { id, role: 'assistant', kind: 'pending', text: '正在查询，请稍候…', createdAt: now };
}

export function createAssistantTextMessage(
  text: string,
  id: string,
  now: number,
): AssistantMessage {
  return { id, role: 'assistant', kind: 'text', text, createdAt: now };
}

export function createAssistantCardMessage(
  card: AssistantCard,
  id: string,
  now: number,
): AssistantMessage {
  return { id, role: 'assistant', kind: 'action', text: card.text, card, createdAt: now };
}

export function createErrorMessage(
  text: string,
  retryText: string,
  id: string,
  now: number,
): AssistantMessage {
  return { id, role: 'assistant', kind: 'error', text, retryText, createdAt: now };
}

function replaceMessage(
  messages: AssistantMessage[],
  targetId: string,
  next: AssistantMessage,
): AssistantMessage[] {
  return messages.map((message) => (message.id === targetId ? next : message));
}

export function assistantReducer(
  state: AssistantChatState,
  action: AssistantAction,
): AssistantChatState {
  switch (action.type) {
    case 'add_user_message':
      return { ...state, messages: [...state.messages, action.message] };

    case 'add_pending':
      return { pending: true, messages: [...state.messages, action.message] };

    case 'resolve_pending':
      return {
        pending: false,
        messages: replaceMessage(state.messages, action.pendingId, action.message),
      };

    case 'fail_pending':
      return {
        pending: false,
        messages: replaceMessage(state.messages, action.pendingId, action.message),
      };

    case 'retry_message':
      return {
        pending: true,
        messages: replaceMessage(state.messages, action.messageId, action.pending),
      };

    case 'reset':
      return createInitialChatState();

    default:
      return state;
  }
}
