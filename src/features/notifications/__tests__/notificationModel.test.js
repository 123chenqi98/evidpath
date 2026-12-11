// S41 站内消息中心模型测试：node 环境，纯函数、不触网、不碰存储。
// 口径：中国日历（Asia/Shanghai），截止当天算 0 天，已截止不提醒，无数据不编造。
import { describe, expect, it } from 'vitest';
import {
  DEADLINE_WINDOW_DAYS,
  DEMO_DETAIL_NOTICE,
  DEMO_TITLE_PREFIX,
  buildDeadlineNotifications,
  buildNotifications,
  buildStatusNotifications,
  buildSubscriptionNotifications,
  collectSubscriptionOptions,
  countUnread,
  deadlineDaysRemaining,
  describeSubscription,
  formatChinaDateTime,
  groupNotifications,
  isDemoApplicationSource,
  isNotificationRead,
  matchesSubscription,
  parseDeadlineDate,
  sortNotifications,
} from '../notificationModel';

/** 中国时间 2026-12-12 12:00（UTC 04:00），作为全部用例的固定时钟 */
const NOW = new Date('2026-12-12T04:00:00.000Z');

function makeJob(overrides = {}) {
  return {
    id: 'JOB-001',
    company: '云帆零售科技（虚构）',
    title: '数据分析校招',
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    direction: '数据分析',
    recruitType: '秋招',
    jdRawText: 'x'.repeat(160),
    responsibilitySummary: [],
    requirementSummary: [],
    requiredSkills: ['SQL'],
    preferredSkills: [],
    riskClues: [],
    source: { isFictional: true, label: '虚构校招 JD 种子' },
    ...overrides,
  };
}

function makeRemoteJob(deadline, overrides = {}) {
  return makeJob({
    id: 'REMOTE-001',
    origin: {
      kind: 'remote',
      sourceLabel: '实习面经看板',
      applyUrl: 'https://example.com/apply',
      announcementUrl: null,
      deadline,
    },
    ...overrides,
  });
}

function makeApplication(overrides = {}) {
  return {
    id: 'APP-0001',
    jobId: 'JOB-001',
    candidateId: 'CAND-LIMING',
    status: '面试中',
    appliedAt: '2026-11-12T09:30:00.000Z',
    updatedAt: '2026-12-02T14:20:00.000Z',
    note: '',
    job: { jobId: 'JOB-001', title: '数据分析校招', city: '杭州' },
    ...overrides,
  };
}

describe('S41 parseDeadlineDate 截止日严格解析', () => {
  it('斜杠 / 连字符 / 中文年月日三种写法解析为同一公历日期', () => {
    expect(parseDeadlineDate('2026/12/31')).toEqual({ year: 2026, month: 12, day: 31 });
    expect(parseDeadlineDate('2026-12-31')).toEqual({ year: 2026, month: 12, day: 31 });
    expect(parseDeadlineDate('2026年12月31日')).toEqual({ year: 2026, month: 12, day: 31 });
  });

  it('不补零与 . 分隔符同样可解析', () => {
    expect(parseDeadlineDate('2026/1/5')).toEqual({ year: 2026, month: 1, day: 5 });
    expect(parseDeadlineDate('2026.1.5')).toEqual({ year: 2026, month: 1, day: 5 });
  });

  it('「招满即止」「截止 2026/12/31」等夹带其他文字的输入一律不解析', () => {
    expect(parseDeadlineDate('招满即止')).toBeNull();
    expect(parseDeadlineDate('截止 2026/12/31')).toBeNull();
    expect(parseDeadlineDate('2026/12/31 24:00')).toBeNull();
  });

  it('缺失值 / 破折号 / 非字符串 / 非法日期返回 null，不臆断', () => {
    expect(parseDeadlineDate(null)).toBeNull();
    expect(parseDeadlineDate(undefined)).toBeNull();
    expect(parseDeadlineDate('')).toBeNull();
    expect(parseDeadlineDate('—')).toBeNull();
    expect(parseDeadlineDate('2026/2/30')).toBeNull();
    expect(parseDeadlineDate('2026/13/01')).toBeNull();
    expect(parseDeadlineDate('2027/2/29')).toBeNull();
    expect(parseDeadlineDate(20261231)).toBeNull();
  });

  it('闰年 2 月 29 日合法', () => {
    expect(parseDeadlineDate('2028/2/29')).toEqual({ year: 2028, month: 2, day: 29 });
  });
});

describe('S41 deadlineDaysRemaining 剩余天数（中国日历）', () => {
  it('截止当天 0 天、未来 N 天为 N、已过为负数', () => {
    expect(deadlineDaysRemaining('2026/12/12', NOW)).toBe(0);
    expect(deadlineDaysRemaining('2026/12/15', NOW)).toBe(3);
    expect(deadlineDaysRemaining('2026/12/19', NOW)).toBe(7);
    expect(deadlineDaysRemaining('2026/12/11', NOW)).toBe(-1);
  });

  it('跨月与跨年按公历天数差计算', () => {
    expect(deadlineDaysRemaining('2027/1/2', NOW)).toBe(21);
    expect(deadlineDaysRemaining('2026/11/30', NOW)).toBe(-12);
  });

  it('按中国当地日历取「今天」：UTC 16:00 已是次日', () => {
    const lateUtc = new Date('2026-12-12T16:00:00.000Z'); // 中国时间 2026-12-13 00:00
    expect(deadlineDaysRemaining('2026/12/13', lateUtc)).toBe(0);
    expect(deadlineDaysRemaining('2026/12/12', lateUtc)).toBe(-1);
  });

  it('不可解析的截止文本与非法时钟都返回 null', () => {
    expect(deadlineDaysRemaining('招满即止', NOW)).toBeNull();
    expect(deadlineDaysRemaining(null, NOW)).toBeNull();
    expect(deadlineDaysRemaining('2026/12/15', new Date('invalid'))).toBeNull();
  });
});

describe('S41 formatChinaDateTime 时间展示', () => {
  it('ISO 时间按中国时区输出到分钟', () => {
    expect(formatChinaDateTime('2026-12-02T14:20:00.000Z')).toBe('2026-12-02 22:20');
    expect(formatChinaDateTime('2026-01-05T00:05:00.000Z')).toBe('2026-01-05 08:05');
  });

  it('空值与非法时间返回「时间未知」，不伪造', () => {
    expect(formatChinaDateTime('')).toBe('时间未知');
    expect(formatChinaDateTime(null)).toBe('时间未知');
    expect(formatChinaDateTime('not-a-date')).toBe('时间未知');
  });
});

describe('S41 buildDeadlineNotifications 截止提醒', () => {
  it('剩余 3 天且未截止：生成 1 条，含岗位名与剩余天数', () => {
    const items = buildDeadlineNotifications([makeRemoteJob('2026/12/15')], NOW);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('deadline');
    expect(items[0].title).toContain('数据分析校招');
    expect(items[0].detail).toContain('还剩 3 天');
    expect(items[0].detail).toContain('2026/12/15');
    expect(items[0].tab).toBe('jobs');
    expect(items[0].urgency).toBe(3);
    expect(items[0].id).toBe('deadline:REMOTE-001:2026-12-15');
  });

  it(`截止日正好 ${DEADLINE_WINDOW_DAYS} 天时提醒、多 1 天不提醒`, () => {
    expect(buildDeadlineNotifications([makeRemoteJob('2026/12/19')], NOW)).toHaveLength(1);
    expect(buildDeadlineNotifications([makeRemoteJob('2026/12/20')], NOW)).toHaveLength(0);
  });

  it('今天截止的岗位提示「今天截止」', () => {
    const items = buildDeadlineNotifications([makeRemoteJob('2026/12/12')], NOW);
    expect(items).toHaveLength(1);
    expect(items[0].detail).toContain('今天截止');
    expect(items[0].urgency).toBe(0);
  });

  it('已截止、招满即止、无 origin 的岗位都不产生提醒', () => {
    expect(buildDeadlineNotifications([makeRemoteJob('2026/12/01')], NOW)).toHaveLength(0);
    expect(buildDeadlineNotifications([makeRemoteJob('招满即止')], NOW)).toHaveLength(0);
    expect(buildDeadlineNotifications([makeJob()], NOW)).toHaveLength(0);
    expect(buildDeadlineNotifications([], NOW)).toHaveLength(0);
  });

  it('多岗位按剩余天数升序排列，最紧急在前', () => {
    const items = buildDeadlineNotifications(
      [
        makeRemoteJob('2026/12/17', { id: 'R-5' }),
        makeRemoteJob('2026/12/14', { id: 'R-2' }),
      ],
      NOW,
    );
    const sorted = sortNotifications(items);
    expect(sorted.map((item) => item.urgency)).toEqual([2, 5]);
    expect(sorted[0].id).toContain('R-2');
  });

  it('同一岗位同一截止日重复推导得到同一 id（已读状态才可保持）', () => {
    const first = buildDeadlineNotifications([makeRemoteJob('2026/12/15')], NOW);
    const second = buildDeadlineNotifications([makeRemoteJob('2026/12/15')], NOW);
    expect(first[0].id).toBe(second[0].id);
  });
});

describe('S41 buildStatusNotifications 投递状态提醒', () => {
  it('「待投递」尚未真正投递，不产生状态提醒', () => {
    expect(buildStatusNotifications([makeApplication({ status: '待投递' })])).toHaveLength(0);
  });

  it('无基线时如实陈述当前状态与真实 updatedAt', () => {
    const items = buildStatusNotifications([makeApplication()]);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('status');
    expect(items[0].title).toBe('投递状态 · 数据分析校招');
    expect(items[0].detail).toContain('「面试中」');
    expect(items[0].detail).toContain('2026-12-02 22:20');
    expect(items[0].tab).toBe('applications');
    expect(items[0].id).toBe('status:APP-0001:面试中:2026-12-02T14:20:00.000Z');
  });

  it('基线状态不同时输出真实的前后状态变更', () => {
    const items = buildStatusNotifications([makeApplication({ status: '笔试' })], {
      'APP-0001': '已投递',
    });
    expect(items[0].title).toBe('状态变更 · 数据分析校招');
    expect(items[0].detail).toContain('由「已投递」变更为「笔试」');
  });

  it('基线状态相同不虚构变更，仍作为未读当前状态呈现', () => {
    const items = buildStatusNotifications([makeApplication()], { 'APP-0001': '面试中' });
    expect(items[0].title).toBe('投递状态 · 数据分析校招');
    expect(items[0].detail).not.toContain('变更为');
  });

  it('updatedAt 变化会换新 id，真实更新后重新变为未读', () => {
    const before = buildStatusNotifications([makeApplication()]);
    const after = buildStatusNotifications([
      makeApplication({ updatedAt: '2026-12-10T08:00:00.000Z' }),
    ]);
    expect(before[0].id).not.toBe(after[0].id);
  });

  it('缺失岗位标题时回落岗位 id；缺失 updatedAt 显示「时间未知」', () => {
    const items = buildStatusNotifications([
      makeApplication({
        jobId: 'JOB-009',
        job: { jobId: 'JOB-009', title: null, city: null },
        updatedAt: '',
      }),
    ]);
    expect(items[0].title).toContain('JOB-009');
    expect(items[0].detail).toContain('时间未知');
  });
});

describe('S41 岗位订阅条件与提醒', () => {
  const subscription = { id: 'sub-1', city: '杭州', direction: '数据分析', createdAt: '2026-12-10T02:00:00.000Z' };

  it('多城岗按原子城市整词命中', () => {
    const multi = makeJob({ city: '上海、杭州、嘉兴' });
    expect(matchesSubscription(multi, subscription)).toBe(true);
    expect(matchesSubscription(makeJob({ city: '上海' }), subscription)).toBe(false);
    expect(matchesSubscription(makeJob({ city: '杭州' }), { ...subscription, direction: '' })).toBe(true);
  });

  it('方向不符不命中；条件为空表示不限', () => {
    expect(matchesSubscription(makeJob({ direction: '数据研发' }), subscription)).toBe(false);
    expect(
      matchesSubscription(makeJob({ direction: '数据研发' }), { ...subscription, direction: '' }),
    ).toBe(true);
  });

  it('订阅文案如实标注未设置的维度为「不限」', () => {
    expect(describeSubscription(subscription)).toBe('杭州 · 数据分析');
    expect(describeSubscription({ ...subscription, city: '', direction: '' })).toBe(
      '不限城市 · 不限方向',
    );
  });

  it('命中未截止岗位生成摘要，包含真实岗位名与命中数', () => {
    const items = buildSubscriptionNotifications([makeRemoteJob('2026/12/15', { city: '杭州' })], [subscription], NOW);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('subscription');
    expect(items[0].title).toBe('岗位订阅 · 杭州 · 数据分析');
    expect(items[0].detail).toContain('命中 1 个未截止岗位');
    expect(items[0].detail).toContain('数据分析校招');
    expect(items[0].tab).toBe('jobs');
  });

  it('已截止岗位不推给用户，全部命中都截止时不出提醒', () => {
    expect(
      buildSubscriptionNotifications([makeRemoteJob('2026/12/01', { city: '杭州' })], [subscription], NOW),
    ).toHaveLength(0);
  });

  it('无截止日（招满即止/种子岗）不臆断截止，保留在订阅命中里', () => {
    expect(buildSubscriptionNotifications([makeJob({ city: '杭州' })], [subscription], NOW)).toHaveLength(1);
  });

  it('零命中不生成通知，绝不编造岗位', () => {
    expect(
      buildSubscriptionNotifications([makeJob({ city: '北京' })], [subscription], NOW),
    ).toHaveLength(0);
  });

  it('命中集变化会换新 id，上新岗位时重新变为未读', () => {
    const before = buildSubscriptionNotifications([makeJob({ city: '杭州' })], [subscription], NOW);
    const after = buildSubscriptionNotifications(
      [makeJob({ city: '杭州' }), makeJob({ id: 'JOB-002', city: '杭州' })],
      [subscription],
      NOW,
    );
    expect(before[0].id).not.toBe(after[0].id);
    expect(after[0].detail).toContain('命中 2 个未截止岗位');
  });

  it('订阅下拉选项复用岗位目录真实城市与方向并去重', () => {
    const options = collectSubscriptionOptions([
      makeJob({ city: '上海、杭州、嘉兴' }),
      makeJob({ id: 'JOB-002', city: '杭州' }),
      makeJob({ id: 'JOB-003', direction: '数据研发' }),
    ]);
    expect(options.cities).toEqual(['上海', '杭州', '嘉兴']);
    expect(options.directions).toEqual(['数据分析', '数据研发']);
    expect(collectSubscriptionOptions([])).toEqual({ cities: [], directions: [] });
  });
});

describe('S41 groupNotifications 分组与排序', () => {
  it('固定三类分组，即使为空也返回分组供界面展示空态', () => {
    const groups = groupNotifications([]);
    expect(groups.map((group) => group.label)).toEqual(['截止提醒', '状态变更', '岗位订阅']);
    expect(groups.every((group) => group.items.length === 0)).toBe(true);
  });

  it('按类型归类，组内截止提醒按紧急度升序、状态按时间倒序', () => {
    const groups = groupNotifications(
      buildNotifications({
        jobs: [
          makeRemoteJob('2026/12/17', { id: 'R-5' }),
          makeRemoteJob('2026/12/14', { id: 'R-2' }),
        ],
        applications: [
          makeApplication({ id: 'APP-1', updatedAt: '2026-11-01T00:00:00.000Z' }),
          makeApplication({ id: 'APP-2', updatedAt: '2026-12-01T00:00:00.000Z' }),
        ],
        now: NOW,
      }),
    );
    expect(groups[0].items.map((item) => item.urgency)).toEqual([2, 5]);
    expect(groups[1].items[0].at).toBe('2026-12-01T00:00:00.000Z');
    expect(groups[2].items).toHaveLength(0);
  });
});

describe('S41 未读数与已读判定', () => {
  const items = buildNotifications({
    jobs: [makeRemoteJob('2026/12/15')],
    applications: [makeApplication()],
    now: NOW,
  });

  it('未读数只统计当前提醒里未读的条目', () => {
    expect(items).toHaveLength(2);
    expect(countUnread(items, [])).toBe(2);
    expect(countUnread(items, [items[0].id])).toBe(1);
    expect(countUnread(items, items.map((item) => item.id))).toBe(0);
  });

  it('已读判定对空值与脏值安全', () => {
    expect(isNotificationRead(items[0].id, items.map((item) => item.id))).toBe(true);
    expect(isNotificationRead('', [items[0].id])).toBe(false);
    expect(isNotificationRead(items[0].id, null)).toBe(false);
  });

  it('全部通知 id 非空且不含 undefined', () => {
    for (const item of items) {
      expect(item.id.length).toBeGreaterThan(0);
      expect(item.id).not.toContain('undefined');
    }
  });
});

describe('S46 演示种子投递的身份标识', () => {
  it('信封声明 fictional_seed 时，投递状态提醒带「演示 · 」前缀并说明不是本人记录', () => {
    const items = buildStatusNotifications([makeApplication()], {}, 'fictional_seed');

    expect(items).toHaveLength(1);
    expect(items[0].title.startsWith(DEMO_TITLE_PREFIX)).toBe(true);
    expect(items[0].title).toContain('投递状态 · 数据分析校招');
    expect(items[0].detail).toContain(DEMO_DETAIL_NOTICE);
    expect(items[0].detail).toContain('「面试中」');
  });

  it('状态变更提醒同样带演示标识，真实的前后状态仍在文案里', () => {
    const items = buildStatusNotifications(
      [makeApplication({ status: '笔试' })],
      { 'APP-0001': '已投递' },
      'fictional_seed',
    );

    expect(items[0].title).toBe(`${DEMO_TITLE_PREFIX}状态变更 · 数据分析校招`);
    expect(items[0].detail).toContain('由「已投递」变更为「笔试」');
    expect(items[0].detail).toContain(DEMO_DETAIL_NOTICE);
  });

  it('非演示来源（未声明或其他来源）不加标识，既有文案保持原样', () => {
    const undeclared = buildStatusNotifications([makeApplication()]);
    expect(undeclared[0].title).toBe('投递状态 · 数据分析校招');
    expect(undeclared[0].detail).not.toContain(DEMO_DETAIL_NOTICE);

    const other = buildStatusNotifications([makeApplication()], {}, 'local_user');
    expect(other[0].title).toBe('投递状态 · 数据分析校招');
    expect(other[0].detail).not.toContain(DEMO_DETAIL_NOTICE);
  });

  it('演示标识只改文案不改 id，已读状态仍可跨刷新保持', () => {
    const plain = buildStatusNotifications([makeApplication()]);
    const marked = buildStatusNotifications([makeApplication()], {}, 'fictional_seed');

    expect(marked[0].id).toBe(plain[0].id);
    expect(countUnread(marked, [plain[0].id])).toBe(0);
  });

  it('演示投递提醒照常保留（不删条），未读数仍如实统计', () => {
    const items = buildStatusNotifications(
      [makeApplication({ id: 'APP-0001' }), makeApplication({ id: 'APP-0002' })],
      {},
      'fictional_seed',
    );

    expect(items).toHaveLength(2);
    expect(countUnread(items, [])).toBe(2);
  });

  it('只有投递类提醒带演示标识，截止提醒与订阅提醒不受影响', () => {
    const items = buildNotifications({
      jobs: [makeRemoteJob('2026/12/15', { city: '杭州' })],
      applications: [makeApplication()],
      applicationsSource: 'fictional_seed',
      subscriptions: [
        { id: 'sub-1', city: '杭州', direction: '', createdAt: '2026-12-10T02:00:00.000Z' },
      ],
      now: NOW,
    });

    const status = items.filter((item) => item.kind === 'status');
    expect(status).toHaveLength(1);
    expect(status[0].title.startsWith(DEMO_TITLE_PREFIX)).toBe(true);

    const others = items.filter((item) => item.kind !== 'status');
    expect(others.length).toBeGreaterThan(0);
    for (const item of others) {
      expect(item.title.startsWith(DEMO_TITLE_PREFIX)).toBe(false);
    }
  });

  it('isDemoApplicationSource 只认 fictional_seed，脏值一律不标记', () => {
    expect(isDemoApplicationSource('fictional_seed')).toBe(true);
    expect(isDemoApplicationSource('local_user')).toBe(false);
    expect(isDemoApplicationSource('')).toBe(false);
    expect(isDemoApplicationSource(undefined)).toBe(false);
    expect(isDemoApplicationSource(null)).toBe(false);
  });
});
