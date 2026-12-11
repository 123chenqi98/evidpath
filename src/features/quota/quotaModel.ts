// S44 免费额度与会员展示：本地配额纯函数模型（node 环境可单测）。
// 纪律：
// 1. 本模块不触网、不引用 api、不直接访问 localStorage：存储端口以接口注入，默认实现见 quotaStore。
// 2. 计数口径真实：只有真正拿到 AI 模型回答才计 1 次；未配置 Key 走内置规则、请求失败一律不计，绝不虚增。
// 3. 只做「额度说明 + 已用/剩余次数 + 用尽提示」：不做支付、不做扣费、不做会员权益，
//    会员相关文案固定带「暂未开放」，不伪造任何付费流程。

/** 配额存储键前缀：沿用 evidpath: 命名空间，版本号只在键内升级，后续版本不改前缀 */
export const QUOTA_STORAGE_PREFIX = 'evidpath:quota:v1:';

/** 本模块唯一持久化键：已用次数 */
export const QUOTA_STORAGE_KEYS = {
  used: `${QUOTA_STORAGE_PREFIX}used`,
} as const;

/** 免费 AI 分析次数上限：本机演示口径，不涉及任何计费，也不对应任何账号权益 */
export const FREE_QUOTA_TOTAL = 20;

/** 如实口径：额度只是本机计数，清除浏览器数据即归零 */
export const QUOTA_LOCAL_NOTICE = '本地统计，清除浏览器数据会重置';

/** 会员入口固定文案：没有支付通道，绝不出现可付款的假按钮 */
export const QUOTA_PLAN_NOTICE = '会员套餐暂未开放';

/**
 * S46 页眉入口文案：只说明入口用途，不含任何次数数字。
 * 额度数字改为点击后在面板里看，避免新用户首屏第一眼就是「免费额度 0/20」。
 */
export const QUOTA_ENTRY_LABEL = '免费额度与会员说明';

/** 用尽时的入口悬浮提示：仍说明「可点击查看」，且同样不把次数数字常驻在页眉 */
export const QUOTA_ENTRY_EXHAUSTED_HINT = '免费额度已用完，点击查看';

/** 额度用尽提示：只提示、不锁功能，并给出真实的重置路径 */
export const QUOTA_EXHAUSTED_NOTICE =
  `免费额度已用完：这里只做提示，不锁任何功能；内置规则指令（如「JOB-001 匹配评分」）照常可用。${QUOTA_LOCAL_NOTICE}。`;

/** 存储端口：只用到三个方法，assistantPrefs / accountStorage 的存储实现结构上可直接注入 */
export interface QuotaStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 额度快照：UI 只读这一份派生结果，文案全部在此拼好，避免组件里散播第二份口径 */
export interface QuotaSnapshot {
  used: number;
  total: number;
  remaining: number;
  exhausted: boolean;
  /** 0~1，供进度条直接使用 */
  usedRatio: number;
  /** 「已用 3 / 共 20 次」 */
  usageText: string;
  /** 「免费额度：已用 3 / 共 20 次」 */
  headline: string;
  /** 「剩余 17 次」/「免费额度已用完」 */
  remainingText: string;
}

/** 次数归一化：只接受有限非负数，向下取整，其余一律按 0 处理 */
export function normalizeUsed(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const floored = Math.floor(value);
  return floored > 0 ? floored : 0;
}

/** 解析存储里的原始字符串：空串/乱码/负数/小数一律安全回落为整数次数 */
export function parseQuotaUsed(raw: string | null): number {
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 0;
  return normalizeUsed(Number(trimmed));
}

/** 读取已用次数：读取异常按「0 次」处理，不把存储错误抛给 UI */
export function readQuotaUsed(storage: QuotaStorage): number {
  try {
    return parseQuotaUsed(storage.getItem(QUOTA_STORAGE_KEYS.used));
  } catch {
    return 0;
  }
}

/** 写入已用次数：隐私模式/配额失败静默降级，返回本次展示用的次数 */
export function writeQuotaUsed(storage: QuotaStorage, used: number): number {
  const next = normalizeUsed(used);
  try {
    storage.setItem(QUOTA_STORAGE_KEYS.used, String(next));
  } catch {
    // 存储不可写：本次会话仍按内存值展示，绝不抛错打断助手回答
  }
  return next;
}

/** 已用次数 +1 并落盘，返回累加后的次数 */
export function incrementQuotaUsed(storage: QuotaStorage): number {
  return writeQuotaUsed(storage, readQuotaUsed(storage) + 1);
}

/** 派生额度快照：total 非法或非正时按 1 兜底，避免除零与「共 0 次」这类失真文案 */
export function computeQuotaSnapshot(used: number, total: number = FREE_QUOTA_TOTAL): QuotaSnapshot {
  const safeTotal = Math.max(1, normalizeUsed(total));
  const safeUsed = normalizeUsed(used);
  const remaining = Math.max(0, safeTotal - safeUsed);
  const exhausted = safeUsed >= safeTotal;
  return {
    used: safeUsed,
    total: safeTotal,
    remaining,
    exhausted,
    usedRatio: Math.min(1, safeUsed / safeTotal),
    usageText: `已用 ${safeUsed} / 共 ${safeTotal} 次`,
    headline: `免费额度：已用 ${safeUsed} / 共 ${safeTotal} 次`,
    remainingText: exhausted ? '免费额度已用完' : `剩余 ${remaining} 次`,
  };
}

/**
 * 一次提问是否计 1 次额度：只有拿到真实模型回答（kind === 'answer'）才计。
 * 规则卡片（card）包括未配置 Key 的内置规则链路与服务端回落，一律不计，避免虚增。
 */
export function countsAgainstQuota(kind: 'answer' | 'card'): boolean {
  return kind === 'answer';
}
