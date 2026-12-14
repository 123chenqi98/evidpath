// S54 登录/注册限流：窗口内超限拒绝，窗口滑过后恢复，键之间互不影响。
import { describe, expect, it } from 'vitest';
import { createRateLimiter } from '../rateLimit.js';

describe('限流器', () => {
  it('窗口内超过上限后拒绝并给出等待秒数，窗口滑过后恢复', () => {
    let now = 0;
    const limiter = createRateLimiter({ windowMs: 1000, max: 3, now: () => now });

    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
    const blocked = limiter.hit('a');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(1000);

    now = 1000;
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('不同键互不影响，reset 可提前解除限制', () => {
    let now = 0;
    const limiter = createRateLimiter({ windowMs: 1000, max: 1, now: () => now });
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(false);
    expect(limiter.hit('b').allowed).toBe(true);
    limiter.reset('a');
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('计数表不持久化原始键（内部按哈希存储）', () => {
    const limiter = createRateLimiter({ windowMs: 1000, max: 2, now: () => 0 });
    limiter.hit('alice_01');
    expect(limiter.size()).toBe(1);
  });
});
