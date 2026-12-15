// S41 站内消息中心模型：截止提醒 / 状态变更 / 岗位订阅三类通知的纯函数推导。
// 纪律：
// 1. 只 import type 与既有只读纯函数（S31 截止三态、S29 城市拆分口径），不 import React/DOM/fetch/storage。
// 2. 通知内容全部来自真实数据：岗位截止日、投递记录 status/updatedAt、用户订阅条件；
//    无数据时返回空数组，由界面显示「暂无提醒」，绝不填充占位通知。
// 3. 不修改入参；空值/脏值一律安全跳过，不产生 NaN/undefined 文案。
import type { ApplicationView, Job } from '@/types';
import type { TabKey } from '@/app/navConfig';
import { resolveDeadlineStatus } from '@/features/jobPool/jobTableModel';
import { buildFilterOptions, splitCities } from '@/features/jobPool/filters';

/** 通知类型：三类固定顺序，界面分组与顺序均以此为准 */
export type NotificationKind = 'deadline' | 'status' | 'subscription';

export const NOTIFICATION_KINDS: NotificationKind[] = ['deadline', 'status', 'subscription'];

export const NOTIFICATION_KIND_LABEL: Record<NotificationKind, string> = {
  deadline: '截止提醒',
  status: '状态变更',
  subscription: '岗位订阅',
};

/** 截止提醒窗口：截止日 ≤7 天且未截止的岗位才提醒 */
export const DEADLINE_WINDOW_DAYS = 7;

/**
 * S46 历史共享记录判定：只认服务端信封自报的 source 字段，不靠岗位名/候选人 id 等硬编码。
 * GET /api/applications 返回 source: 'fictional_seed' 时，整份投递数据都来自旧版本共享内存，
 * 与当前浏览器用户无关；本地也没有账号体系可供比对 candidateId，故信封字段是唯一可靠判据。
 */
export const DEMO_APPLICATION_SOURCE = 'fictional_seed';

/** 非本人投递提醒的标题前缀：让用户一眼看出这条不是自己的投递 */
export const DEMO_TITLE_PREFIX = '旧记录 · ';

/** 非本人投递提醒的补充说明：解释为什么不该把它当成本人状态 */
export const DEMO_DETAIL_NOTICE = '来自旧版本共享内存记录，不是你的投递记录';

/** 是否为历史共享来源：只有明确等于 fictional_seed 才成立，脏值一律不标记 */
export function isDemoApplicationSource(source: unknown): boolean {
  return source === DEMO_APPLICATION_SOURCE;
}

/** 单条站内提醒：内容与跳转目标均由真实数据推导，不含任何占位填充 */
export interface AppNotification {
  /** 稳定 id：同一事实重复推导得到同一 id，已读状态才能在刷新后继续保持 */
  id: string;
  kind: NotificationKind;
  title: string;
  detail: string;
  /** 点击「前往查看」跳转的模块 */
  tab: TabKey;
  /** 事实时间：截止提醒取截止日、状态变更取 updatedAt、订阅取订阅创建时间 */
  at: string;
  /** 紧急度：截止提醒为剩余天数（升序排前），其余恒 0 */
  urgency: number;
}

/** 按类型分组后的渲染模型 */
export interface NotificationGroup {
  kind: NotificationKind;
  label: string;
  items: AppNotification[];
}

/** 岗位订阅条件：city/direction 为空表示该维度不限 */
export interface NotificationSubscription {
  id: string;
  city: string;
  direction: string;
  createdAt: string;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

const DAY_MS = 86400000;
const MISSING_DEADLINE = '—';

/** 中国当地日历格式化器：与 S31 截止三态同一时区口径（Asia/Shanghai 公历） */
const chinaCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Shanghai',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/**
 * 严格日期解析：整串锚定「年 4 位 + 分隔符 + 月 1~2 位 + 分隔符 + 日 1~2 位」，
 * 与 S31 resolveDeadlineStatus 完全相同的文本口径；「招满即止」「截止 2026/12/31」
 * 等夹带其他文字的输入一律无法命中，返回 null 而不是臆断。
 */
export function parseDeadlineDate(text: unknown): CalendarDate | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed === MISSING_DEADLINE) return null;

  const match = trimmed.match(/^(\d{4})(?:([/.-])(\d{1,2})\2(\d{1,2})|年(\d{1,2})月(\d{1,2})日?)$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[3] ?? match[5]);
  const day = Number(match[4] ?? match[6]);
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;

  const monthDays = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthDays[month - 1]) return null;

  return { year, month, day };
}

/** 公历日期折算为 UTC 日序号：只用于求天数差，不受本地时区影响 */
function toDayIndex(date: CalendarDate): number {
  return Math.round(Date.UTC(date.year, date.month - 1, date.day) / DAY_MS);
}

/** 中国日历「今天」的日序号；时钟非法时返回 null，绝不产生 NaN */
function chinaTodayIndex(now: Date): number | null {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const parts = chinaCalendar.formatToParts(now);
  const read = (type: 'year' | 'month' | 'day'): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number(found.value) : Number.NaN;
  };
  const year = read('year');
  const month = read('month');
  const day = read('day');
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  return toDayIndex({ year, month, day });
}

/** 距截止日剩余天数：截止当天为 0，已过为负数；文本不可解析或时钟非法返回 null */
export function deadlineDaysRemaining(
  deadlineText: unknown,
  now: Date = new Date(),
): number | null {
  const target = parseDeadlineDate(deadlineText);
  const today = chinaTodayIndex(now);
  if (!target || today === null) return null;
  return toDayIndex(target) - today;
}

/** 截止提醒的排序/展示时间：补零为 YYYY-MM-DD，保证字典序等于日期序 */
function deadlineToAt(date: CalendarDate): string {
  return `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
}

/** 时间展示：统一按中国时区输出 YYYY-MM-DD HH:mm；空值/非法时间返回「时间未知」，不臆造 */
export function formatChinaDateTime(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) return '时间未知';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  const parts = chinaCalendar.formatToParts(date);
  const read = (type: 'year' | 'month' | 'day' | 'hour' | 'minute'): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  const year = read('year');
  const month = read('month');
  const day = read('day');
  const hour = read('hour');
  const minute = read('minute');
  if (!year || !month || !day) return '时间未知';
  return `${year}-${month}-${day} ${hour}:${minute}`;
}

/**
 * 截止提醒：只收 origin.deadline 可解析为明确公历日期、按中国日历未截止、
 * 且剩余天数落在 [0, 7] 的岗位；标题含岗位名与剩余天数，绝不编造截止信息。
 */
export function buildDeadlineNotifications(
  jobs: readonly Job[],
  now: Date = new Date(),
): AppNotification[] {
  const list = Array.isArray(jobs) ? jobs : [];
  const items: AppNotification[] = [];

  for (const job of list) {
    if (!job || typeof job.id !== 'string' || !job.id) continue;
    const deadlineText = job.origin?.deadline;
    // 复用 S31 截止三态：unknown（「招满即止」/缺省）不提醒，closed 已截止也不提醒
    if (resolveDeadlineStatus(deadlineText, now) !== 'open') continue;

    const days = deadlineDaysRemaining(deadlineText, now);
    const parsed = parseDeadlineDate(deadlineText);
    if (days === null || !parsed || days > DEADLINE_WINDOW_DAYS) continue;

    const deadline = deadlineToAt(parsed);
    const remainText = days === 0 ? '今天截止' : `还剩 ${days} 天`;
    items.push({
      id: `deadline:${job.id}:${deadline}`,
      kind: 'deadline',
      title: `截止提醒 · ${job.company} ${job.title}`,
      detail: `网申截止 ${deadlineText}，${remainText}`,
      tab: 'jobs',
      at: deadline,
      urgency: days,
    });
  }

  return items;
}

/**
 * 状态变更提醒：只消费投递记录真实的 status/updatedAt。
 * - 已存基线与当前状态不同 → 「状态由 A 变更为 B」；
 * - 首次见到该记录（无基线）→ 如实陈述「当前状态」，不臆造历史变更。
 * 「待投递」尚未真正投递，不产生状态提醒。
 * S46：applicationsSource 直接透传 GET /api/applications 响应信封的 source；
 * 为 fictional_seed 时整条提醒加「旧记录」身份标识，通知本身照常保留以免掩盖历史状态。
 */
export function buildStatusNotifications(
  applications: readonly ApplicationView[],
  previousStatuses: Readonly<Record<string, string>> = {},
  applicationsSource: unknown = '',
): AppNotification[] {
  const list = Array.isArray(applications) ? applications : [];
  const items: AppNotification[] = [];
  const demo = isDemoApplicationSource(applicationsSource);

  for (const app of list) {
    if (!app || typeof app.id !== 'string' || !app.id) continue;
    if (app.status === '待投递') continue;

    const updatedAt = typeof app.updatedAt === 'string' ? app.updatedAt : '';
    const previous = previousStatuses?.[app.id];
    const changed =
      typeof previous === 'string' && previous.length > 0 && previous !== app.status;
    const jobTitle =
      typeof app.job?.title === 'string' && app.job.title.length > 0 ? app.job.title : app.jobId;
    const baseTitle = changed ? `状态变更 · ${jobTitle}` : `投递状态 · ${jobTitle}`;
    const baseDetail = changed
      ? `投递状态由「${previous}」变更为「${app.status}」，记录更新于 ${formatChinaDateTime(updatedAt)}`
      : `当前投递状态「${app.status}」，记录更新于 ${formatChinaDateTime(updatedAt)}`;

    items.push({
      id: `status:${app.id}:${app.status}:${updatedAt}`,
      kind: 'status',
      title: demo ? `${DEMO_TITLE_PREFIX}${baseTitle}` : baseTitle,
      detail: demo ? `${baseDetail}（${DEMO_DETAIL_NOTICE}）` : baseDetail,
      tab: 'applications',
      at: updatedAt,
      urgency: 0,
    });
  }

  return items;
}

/** 订阅条件展示文案：未设置维度如实写「不限」，不臆造条件 */
export function describeSubscription(subscription: NotificationSubscription): string {
  const city = subscription?.city ? subscription.city : '不限城市';
  const direction = subscription?.direction ? subscription.direction : '不限方向';
  return `${city} · ${direction}`;
}

/** 岗位是否命中订阅条件：城市按 S29 原子词整词匹配（多城岗任一命中），方向整词相等 */
export function matchesSubscription(job: Job, subscription: NotificationSubscription): boolean {
  if (!job || !subscription) return false;
  if (subscription.city && !splitCities(job.city).includes(subscription.city)) return false;
  if (subscription.direction && job.direction !== subscription.direction) return false;
  return true;
}

/**
 * 岗位订阅提醒：每条订阅只产出一条「当前命中」事实摘要，命中集变化即换新 id，
 * 从而在上新岗位时重新变为未读。零命中不生成通知，绝不编造岗位。
 */
export function buildSubscriptionNotifications(
  jobs: readonly Job[],
  subscriptions: readonly NotificationSubscription[],
  now: Date = new Date(),
): AppNotification[] {
  const list = Array.isArray(jobs) ? jobs : [];
  const subs = Array.isArray(subscriptions) ? subscriptions : [];
  const items: AppNotification[] = [];

  for (const subscription of subs) {
    if (!subscription || typeof subscription.id !== 'string' || !subscription.id) continue;

    const matched = list.filter(
      (job) =>
        job &&
        matchesSubscription(job, subscription) &&
        // 已截止岗位不再推给用户；unknown（含「招满即止」）不臆断截止，保留
        resolveDeadlineStatus(job.origin?.deadline, now) !== 'closed',
    );
    if (matched.length === 0) continue;

    const sorted = [...matched].sort((a, b) => {
      const left = deadlineDaysRemaining(a.origin?.deadline, now);
      const right = deadlineDaysRemaining(b.origin?.deadline, now);
      if (left === null && right === null) return a.id.localeCompare(b.id);
      if (left === null) return 1;
      if (right === null) return -1;
      if (left !== right) return left - right;
      return a.id.localeCompare(b.id);
    });

    const digest = sorted.map((job) => job.id).join('|');
    const preview = sorted.slice(0, 3).map((job) => `${job.company} ${job.title}`);
    const tail = sorted.length > preview.length ? ` 等，共 ${sorted.length} 个` : '';

    items.push({
      id: `subscription:${subscription.id}:${digest}`,
      kind: 'subscription',
      title: `岗位订阅 · ${describeSubscription(subscription)}`,
      detail: `命中 ${sorted.length} 个未截止岗位：${preview.join('；')}${tail}`,
      tab: 'jobs',
      at: typeof subscription.createdAt === 'string' ? subscription.createdAt : '',
      urgency: 0,
    });
  }

  return items;
}

/** 订阅下拉选项：直接复用岗位池的筛选项口径，选项即真实目录里存在的城市/方向 */
export function collectSubscriptionOptions(jobs: readonly Job[]): {
  cities: string[];
  directions: string[];
} {
  const list = Array.isArray(jobs) ? jobs.filter((job) => job && typeof job.id === 'string') : [];
  const options = buildFilterOptions([...list]);
  return { cities: options.cities, directions: options.directions };
}

/** 组内排序：截止提醒按剩余天数升序（越急越前），其余按事实时间倒序 */
export function sortNotifications(items: readonly AppNotification[]): AppNotification[] {
  const list = Array.isArray(items) ? [...items] : [];
  return list.sort((a, b) => {
    if (a.kind === 'deadline' && b.kind === 'deadline' && a.urgency !== b.urgency) {
      return a.urgency - b.urgency;
    }
    if (a.at === b.at) return a.id.localeCompare(b.id);
    return a.at < b.at ? 1 : -1;
  });
}

/** 固定三类分组：即使某类为零条也返回该分组，界面据此展示「暂无提醒」空态 */
export function groupNotifications(items: readonly AppNotification[]): NotificationGroup[] {
  const list = Array.isArray(items) ? items : [];
  return NOTIFICATION_KINDS.map((kind) => ({
    kind,
    label: NOTIFICATION_KIND_LABEL[kind],
    items: sortNotifications(list.filter((item) => item.kind === kind)),
  }));
}

export interface BuildNotificationsInput {
  jobs?: readonly Job[];
  applications?: readonly ApplicationView[];
  /** S46：GET /api/applications 响应信封的 source，用于判定投递类提醒是否来自旧版本共享内存 */
  applicationsSource?: unknown;
  previousStatuses?: Readonly<Record<string, string>>;
  subscriptions?: readonly NotificationSubscription[];
  now?: Date;
}

/** 统一入口：三类通知合并为一份列表，类型内顺序由 groupNotifications 负责 */
export function buildNotifications(input: BuildNotificationsInput): AppNotification[] {
  const now = input?.now instanceof Date ? input.now : new Date();
  const jobs = input?.jobs ?? [];
  return [
    ...buildDeadlineNotifications(jobs, now),
    ...buildStatusNotifications(
      input?.applications ?? [],
      input?.previousStatuses ?? {},
      input?.applicationsSource,
    ),
    ...buildSubscriptionNotifications(jobs, input?.subscriptions ?? [], now),
  ];
}

/** 是否已读：readIds 由存储层维护，纯比较不改入参 */
export function isNotificationRead(id: string, readIds: readonly string[]): boolean {
  if (typeof id !== 'string' || !id) return false;
  return Array.isArray(readIds) && readIds.includes(id);
}

/** 真实未读数：只统计当前仍存在的提醒，历史已读 id 残留不会撑大角标 */
export function countUnread(
  items: readonly AppNotification[],
  readIds: readonly string[],
): number {
  const list = Array.isArray(items) ? items : [];
  return list.filter((item) => !isNotificationRead(item.id, readIds)).length;
}
