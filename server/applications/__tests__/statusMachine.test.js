import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  TERMINAL_STATUSES,
  IllegalStatusTransitionError,
  assertTransition,
  canTransition,
  isTerminalStatus,
  isValidStatus,
  nextStatuses,
} from '../statusMachine.js';

// 手写合法流转期望值，与实现中的 TRANSITIONS 独立维护，防止两边一起错
const EXPECTED_TRANSITIONS = {
  待投递: ['已投递', '已关闭'],
  已投递: ['笔试', '已关闭'],
  笔试: ['面试中', '已拒绝', '已关闭'],
  面试中: ['Offer', '已拒绝', '已关闭'],
  Offer: [],
  已拒绝: [],
  已关闭: [],
};

describe('状态机七态枚举与终态', () => {
  it('恰好暴露七个状态且顺序固定', () => {
    expect(APPLICATION_STATUSES).toEqual([
      '待投递',
      '已投递',
      '笔试',
      '面试中',
      'Offer',
      '已拒绝',
      '已关闭',
    ]);
  });

  it('Offer / 已拒绝 / 已关闭 为终态', () => {
    for (const status of APPLICATION_STATUSES) {
      expect(isTerminalStatus(status)).toBe(TERMINAL_STATUSES.includes(status));
    }
    expect(TERMINAL_STATUSES).toHaveLength(3);
  });

  it('isValidStatus 拦截未知状态与非字符串', () => {
    expect(isValidStatus('笔试')).toBe(true);
    expect(isValidStatus('入职')).toBe(false);
    expect(isValidStatus(undefined)).toBe(false);
    expect(isValidStatus(null)).toBe(false);
  });
});

describe('合法流转全枚举', () => {
  for (const [from, targets] of Object.entries(EXPECTED_TRANSITIONS)) {
    for (const to of targets) {
      it(`${from} → ${to} 合法`, () => {
        expect(canTransition(from, to)).toBe(true);
        expect(() => assertTransition(from, to)).not.toThrow();
        expect(nextStatuses(from)).toContain(to);
      });
    }
  }

  it('主链可一路推进到 Offer', () => {
    const chain = ['待投递', '已投递', '笔试', '面试中', 'Offer'];
    for (let i = 0; i < chain.length - 1; i += 1) {
      expect(canTransition(chain[i], chain[i + 1])).toBe(true);
    }
  });
});

describe('非法流转 7×7 全枚举', () => {
  for (const from of APPLICATION_STATUSES) {
    for (const to of APPLICATION_STATUSES) {
      const legal = EXPECTED_TRANSITIONS[from].includes(to);
      if (!legal) {
        it(`${from} → ${to} 非法并抛 illegal_status_transition`, () => {
          expect(canTransition(from, to)).toBe(false);
          try {
            assertTransition(from, to);
            throw new Error('应当抛错但未抛');
          } catch (err) {
            expect(err).toBeInstanceOf(IllegalStatusTransitionError);
            expect(err.code).toBe('illegal_status_transition');
            // message 必须带出当前态与目标态
            expect(err.message).toContain(from);
            expect(err.message).toContain(to);
            expect(err.from).toBe(from);
            expect(err.to).toBe(to);
          }
        });
      }
    }
  }

  it('终态拒绝一切流转（含维持原态）', () => {
    for (const terminal of TERMINAL_STATUSES) {
      expect(nextStatuses(terminal)).toEqual([]);
      for (const target of APPLICATION_STATUSES) {
        expect(canTransition(terminal, target)).toBe(false);
      }
    }
  });

  it('nextStatuses 返回拷贝，外部修改不污染状态表', () => {
    const targets = nextStatuses('笔试');
    targets.push('Offer');
    expect(canTransition('笔试', 'Offer')).toBe(false);
    expect(nextStatuses('笔试')).toEqual(['面试中', '已拒绝', '已关闭']);
  });
});
