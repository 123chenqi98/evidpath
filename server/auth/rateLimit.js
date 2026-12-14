// S54 登录/注册限流：进程内滑动窗口计数器。
// 纪律：只做内存态（ECS 单进程足够），键为「用户名/来源地址」的哈希前缀，不落库、不打印原始输入。
import { createHash } from 'node:crypto';

function hashKey(key) {
  return createHash('sha256').update(String(key)).digest('hex').slice(0, 32);
}

/**
 * @param {object} opts
 * @param {number} opts.windowMs 窗口长度
 * @param {number} opts.max     窗口内允许次数
 * @param {() => number} [opts.now] 毫秒时钟（测试注入）
 */
export function createRateLimiter({ windowMs, max, now = () => Date.now() }) {
  const buckets = new Map();

  function prune(timestamp) {
    if (buckets.size < 512) return;
    for (const [key, bucket] of buckets) {
      if (timestamp - bucket.start >= windowMs) buckets.delete(key);
    }
  }

  /** 记一次尝试：超限时 allowed=false 并给出建议等待毫秒数 */
  function hit(rawKey) {
    const key = hashKey(rawKey);
    const timestamp = now();
    prune(timestamp);
    let bucket = buckets.get(key);
    if (!bucket || timestamp - bucket.start >= windowMs) {
      bucket = { start: timestamp, count: 0 };
      buckets.set(key, bucket);
    }
    if (bucket.count >= max) {
      return {
        allowed: false,
        retryAfterMs: Math.max(0, bucket.start + windowMs - timestamp),
      };
    }
    bucket.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  function reset(rawKey) {
    buckets.delete(hashKey(rawKey));
  }

  function size() {
    return buckets.size;
  }

  return { hit, reset, size };
}
