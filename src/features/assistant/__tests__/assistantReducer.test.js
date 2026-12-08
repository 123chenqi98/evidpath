// S11 助手会话 reducer 纯逻辑测试：node 环境；id/时间戳全部显式注入，断言可重放。
import { describe, expect, it } from 'vitest';
import {
  assistantReducer,
  createAssistantCardMessage,
  createErrorMessage,
  createInitialChatState,
  createPendingMessage,
  createUserMessage,
} from '../assistantReducer';

function buildCard() {
  return {
    kind: 'match',
    degraded: true,
    text: 'JOB-001 总分 82 分',
    nav: { tab: 'cluster' },
  };
}

describe('初始状态', () => {
  it('消息为空且无在途请求', () => {
    expect(createInitialChatState()).toEqual({ messages: [], pending: false });
  });
});

describe('消息追加顺序', () => {
  it('用户消息 → 占位 → 动作卡按入列顺序排列，pending 随占位开合', () => {
    let state = createInitialChatState();
    const user = createUserMessage('JOB-001 匹配评分', 'm1', 1000);
    const pending = createPendingMessage('m2', 1001);
    const card = createAssistantCardMessage(buildCard(), 'm3', 1002);

    state = assistantReducer(state, { type: 'add_user_message', message: user });
    expect(state.messages.map((m) => m.id)).toEqual(['m1']);
    expect(state.pending).toBe(false);

    state = assistantReducer(state, { type: 'add_pending', message: pending });
    expect(state.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(state.pending).toBe(true);
    expect(state.messages[1].kind).toBe('pending');

    state = assistantReducer(state, {
      type: 'resolve_pending',
      pendingId: 'm2',
      message: card,
    });
    expect(state.messages.map((m) => m.id)).toEqual(['m1', 'm3']);
    expect(state.pending).toBe(false);
    expect(state.messages[1].kind).toBe('action');
    expect(state.messages[1].card.kind).toBe('match');
  });
});

describe('错误卡入列', () => {
  it('占位被错误卡替换并保留重试原文，pending 复位', () => {
    let state = createInitialChatState();
    state = assistantReducer(state, {
      type: 'add_pending',
      message: createPendingMessage('p1', 1000),
    });

    const error = createErrorMessage('请求失败（500）', 'JOB-001 匹配评分', 'e1', 1001);
    state = assistantReducer(state, { type: 'fail_pending', pendingId: 'p1', message: error });

    expect(state.pending).toBe(false);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].id).toBe('e1');
    expect(state.messages[0].kind).toBe('error');
    expect(state.messages[0].retryText).toBe('JOB-001 匹配评分');
  });
});

describe('重试占位替换', () => {
  it('错误卡被新的占位消息原位替换，pending 重新打开', () => {
    let state = createInitialChatState();
    const error = createErrorMessage('请求失败', '查投递进度', 'e1', 1000);
    state = { pending: false, messages: [error] };

    const pending = createPendingMessage('p2', 1001);
    state = assistantReducer(state, {
      type: 'retry_message',
      messageId: 'e1',
      pending,
    });

    expect(state.pending).toBe(true);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0].id).toBe('p2');
    expect(state.messages[0].kind).toBe('pending');
  });
});

describe('不可变更新', () => {
  it('每次 dispatch 返回新 state/新数组，原消息对象与原 state 不被修改', () => {
    const initial = createInitialChatState();
    const user = createUserMessage('帮助', 'm1', 1000);
    const next = assistantReducer(initial, { type: 'add_user_message', message: user });

    expect(next).not.toBe(initial);
    expect(next.messages).not.toBe(initial.messages);
    expect(initial.messages).toEqual([]);
    expect(next.messages[0]).toBe(user);

    const pending = createPendingMessage('p1', 1001);
    const withPending = assistantReducer(next, { type: 'add_pending', message: pending });
    expect(withPending.messages).not.toBe(next.messages);
    // 历史消息引用保持稳定
    expect(withPending.messages[0]).toBe(next.messages[0]);
    expect(next.messages).toHaveLength(1);
  });

  it('reset 回到初始空态', () => {
    let state = createInitialChatState();
    state = assistantReducer(state, {
      type: 'add_user_message',
      message: createUserMessage('帮助', 'm1', 1000),
    });
    state = assistantReducer(state, { type: 'reset' });
    expect(state).toEqual(createInitialChatState());
  });
});
