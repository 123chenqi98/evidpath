// S19 投递追踪纯函数测试：node 环境，无 React 渲染、不触网、不碰存储。
// S59 追加：条目归一、默认排序、状态筛选、关键词搜索、四档计数、待办预览截断。
// 沿用 workbenchModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  TRACKING_FILTERS,
  TRACKING_PREVIEW_LIMIT,
  buildTrackingEntriesFromTodos,
  compareTrackingEntries,
  countTrackingEntries,
  deriveTimeline,
  entryFromApplication,
  entryFromTodo,
  filterTrackingEntries,
  matchesTrackingKeyword,
  previewTrackingEntries,
  sortTrackingEntries,
} from '../trackingModel';

function findNode(timeline, status) {
  return timeline.nodes.find((node) => node.status === status);
}

function createItem(overrides = {}) {
  return {
    status: '待投递',
    appliedAt: null,
    updatedAt: '2026-12-05T08:00:00.000Z',
    ...overrides,
  };
}

/** 单条投递记录样本：默认是「已投递」，公司/岗位/备注齐全 */
function createView(overrides = {}) {
  return {
    id: 'APP-0001',
    jobId: 'JOB-001',
    candidateId: 'C-001',
    status: '已投递',
    appliedAt: '2026-12-01T02:00:00.000Z',
    updatedAt: '2026-12-02T03:00:00.000Z',
    note: '已发邮件跟进',
    job: {
      jobId: 'JOB-001',
      title: '前端开发工程师',
      city: '杭州',
      company: '示例科技',
      decision: '推荐',
    },
    resumeVersion: { id: 'RV-01', name: '默认简历 v1' },
    ...overrides,
  };
}

/** 单条待办样本：overview.todos 元素形状 */
function createTodo(overrides = {}) {
  return {
    applicationId: 'APP-0001',
    jobId: 'JOB-001',
    title: '前端开发工程师',
    status: '已投递',
    nextStatuses: ['笔试', '已关闭'],
    note: '已发邮件跟进',
    ...overrides,
  };
}

describe('deriveTimeline 主链五态划分', () => {
  it('待投递：自身为 current，其余主链节点 pending，appliedAt=null 不产生任何编造时间', () => {
    const timeline = deriveTimeline(
      createItem({ status: '待投递', appliedAt: null, updatedAt: '2026-12-05T08:00:00.000Z' }),
    );

    expect(timeline.terminalBranch).toBeNull();
    expect(findNode(timeline, '待投递').state).toBe('current');
    expect(findNode(timeline, '待投递').timestamp).toBe('2026-12-05T08:00:00.000Z');
    for (const status of ['已投递', '笔试', '面试中', 'Offer']) {
      expect(findNode(timeline, status).state).toBe('pending');
      expect(findNode(timeline, status).timestamp).toBeNull();
    }
  });

  it('已投递：已投递节点 current 取 updatedAt，待投递 reached，后续节点 pending', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '已投递',
        appliedAt: '2026-11-12T09:30:00.000Z',
        updatedAt: '2026-11-12T09:30:00.000Z',
      }),
    );

    expect(findNode(timeline, '待投递').state).toBe('reached');
    expect(findNode(timeline, '待投递').timestamp).toBeNull();
    const applied = findNode(timeline, '已投递');
    expect(applied.state).toBe('current');
    // 服务端同次流转 appliedAt 与 updatedAt 共用同一时间戳，current 节点权威取 updatedAt
    expect(applied.timestamp).toBe('2026-11-12T09:30:00.000Z');
    expect(findNode(timeline, '笔试').state).toBe('pending');
    expect(findNode(timeline, '面试中').state).toBe('pending');
    expect(findNode(timeline, 'Offer').state).toBe('pending');
  });

  it('笔试：current 取 updatedAt，已投递 reached 取 appliedAt，其余 reached/pending 正确', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '笔试',
        appliedAt: '2026-11-20T02:10:00.000Z',
        updatedAt: '2026-11-28T10:05:00.000Z',
      }),
    );

    expect(findNode(timeline, '待投递').state).toBe('reached');
    expect(findNode(timeline, '已投递').state).toBe('reached');
    expect(findNode(timeline, '已投递').timestamp).toBe('2026-11-20T02:10:00.000Z');
    expect(findNode(timeline, '笔试').state).toBe('current');
    expect(findNode(timeline, '笔试').timestamp).toBe('2026-11-28T10:05:00.000Z');
    expect(findNode(timeline, '面试中').state).toBe('pending');
    expect(findNode(timeline, 'Offer').state).toBe('pending');
  });

  it('面试中：current 取 updatedAt，前四态中除当前态外均 reached，Offer pending', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '面试中',
        appliedAt: '2026-11-12T09:30:00.000Z',
        updatedAt: '2026-12-02T14:20:00.000Z',
      }),
    );

    expect(findNode(timeline, '待投递').state).toBe('reached');
    expect(findNode(timeline, '已投递').state).toBe('reached');
    expect(findNode(timeline, '笔试').state).toBe('reached');
    expect(findNode(timeline, '面试中').state).toBe('current');
    expect(findNode(timeline, '面试中').timestamp).toBe('2026-12-02T14:20:00.000Z');
    expect(findNode(timeline, 'Offer').state).toBe('pending');
    expect(findNode(timeline, 'Offer').timestamp).toBeNull();
  });

  it('Offer：主链末端为 current 且 terminalBranch 为 null（Offer 属主链态而非分支态）', () => {
    const timeline = deriveTimeline(
      createItem({
        status: 'Offer',
        appliedAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-12-08T03:30:00.000Z',
      }),
    );

    expect(timeline.terminalBranch).toBeNull();
    for (const status of ['待投递', '已投递', '笔试', '面试中']) {
      expect(findNode(timeline, status).state).toBe('reached');
    }
    expect(findNode(timeline, 'Offer').state).toBe('current');
    expect(findNode(timeline, 'Offer').timestamp).toBe('2026-12-08T03:30:00.000Z');
  });
});

describe('deriveTimeline 已拒绝/已关闭终态分支', () => {
  it('已拒绝且 appliedAt 非空：终态分支正确，待投递/已投递 reached，其余主链节点 pending', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '已拒绝',
        appliedAt: '2026-11-15T07:00:00.000Z',
        updatedAt: '2026-11-25T12:00:00.000Z',
      }),
    );

    expect(timeline.terminalBranch).toEqual({
      status: '已拒绝',
      at: '2026-11-25T12:00:00.000Z',
    });
    expect(findNode(timeline, '待投递').state).toBe('reached');
    expect(findNode(timeline, '待投递').timestamp).toBeNull();
    expect(findNode(timeline, '已投递').state).toBe('reached');
    expect(findNode(timeline, '已投递').timestamp).toBe('2026-11-15T07:00:00.000Z');
    for (const status of ['笔试', '面试中', 'Offer']) {
      expect(findNode(timeline, status).state).toBe('pending');
      expect(findNode(timeline, status).timestamp).toBeNull();
    }
  });

  it('已关闭且 appliedAt 为 null：已投递节点不得臆测到达，标 pending 且 timestamp=null', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '已关闭',
        appliedAt: null,
        updatedAt: '2026-12-06T01:00:00.000Z',
      }),
    );

    expect(timeline.terminalBranch).toEqual({
      status: '已关闭',
      at: '2026-12-06T01:00:00.000Z',
    });
    expect(findNode(timeline, '待投递').state).toBe('reached');
    expect(findNode(timeline, '已投递').state).toBe('pending');
    expect(findNode(timeline, '已投递').timestamp).toBeNull();
    for (const status of ['笔试', '面试中', 'Offer']) {
      expect(findNode(timeline, status).state).toBe('pending');
    }
  });

  it('已拒绝且 appliedAt 非空：终态分支时间取 updatedAt 而非 appliedAt', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '已拒绝',
        appliedAt: '2026-11-15T07:00:00.000Z',
        updatedAt: '2026-11-26T09:00:00.000Z',
      }),
    );

    expect(timeline.terminalBranch?.at).toBe('2026-11-26T09:00:00.000Z');
  });
});

describe('deriveTimeline 时间戳纪律', () => {
  it('任意主链样本：除已投递节点(appliedAt)与当前节点(updatedAt)外，所有节点 timestamp 为 null', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '面试中',
        appliedAt: '2026-11-12T09:30:00.000Z',
        updatedAt: '2026-12-02T14:20:00.000Z',
      }),
    );

    for (const node of timeline.nodes) {
      if (node.status === '面试中') {
        expect(node.timestamp).toBe('2026-12-02T14:20:00.000Z');
      } else if (node.status === '已投递') {
        expect(node.timestamp).toBe('2026-11-12T09:30:00.000Z');
      } else {
        expect(node.timestamp).toBeNull();
      }
    }
  });

  it('终态样本：主链只允许已投递节点携带 appliedAt，终态时间只出现在 terminalBranch', () => {
    const timeline = deriveTimeline(
      createItem({
        status: '已拒绝',
        appliedAt: '2026-11-15T07:00:00.000Z',
        updatedAt: '2026-11-25T12:00:00.000Z',
      }),
    );

    const timedNodes = timeline.nodes.filter((node) => node.timestamp !== null);
    expect(timedNodes.map((node) => node.status)).toEqual(['已投递']);
    expect(timedNodes[0].timestamp).toBe('2026-11-15T07:00:00.000Z');
  });
});

// ---- S59 条目归一：追踪页列表与首页待办共用同一份结构 ----

describe('entryFromApplication 条目归一', () => {
  it('非终态记录：公司/岗位/备注/时间原样映射，下一步取状态机主推进目标', () => {
    const entry = entryFromApplication(createView());

    expect(entry.id).toBe('APP-0001');
    expect(entry.jobId).toBe('JOB-001');
    expect(entry.title).toBe('前端开发工程师');
    expect(entry.company).toBe('示例科技');
    expect(entry.note).toBe('已发邮件跟进');
    expect(entry.appliedAt).toBe('2026-12-01T02:00:00.000Z');
    expect(entry.updatedAt).toBe('2026-12-02T03:00:00.000Z');
    expect(entry.resumeVersionName).toBe('默认简历 v1');
    expect(entry.decision).toBe('推荐');
    expect(entry.nextStatus).toBe('笔试');
    expect(entry.nextStatuses).toEqual(['笔试', '已关闭']);
    expect(entry.terminal).toBe(false);
    expect(entry.actionable).toBe(true);
    expect(entry.inProgress).toBe(true);
  });

  it('待投递（appliedAt=null）：算待行动但不算进行中，主推进目标是已投递', () => {
    const entry = entryFromApplication(
      createView({
        status: '待投递',
        appliedAt: null,
        job: { jobId: 'JOB-001', title: '岗位', city: '杭州' },
        resumeVersion: null,
      }),
    );

    expect(entry.inProgress).toBe(false);
    expect(entry.actionable).toBe(true);
    expect(entry.nextStatus).toBe('已投递');
    expect(entry.company).toBeNull();
    expect(entry.resumeVersionName).toBeNull();
    expect(entry.decision).toBeNull();
  });

  it.each([
    ['Offer'],
    ['已拒绝'],
    ['已关闭'],
  ])('终态 %s：terminal=true、actionable=false、nextStatus=null', (status) => {
    const entry = entryFromApplication(createView({ status }));

    expect(entry.terminal).toBe(true);
    expect(entry.actionable).toBe(false);
    expect(entry.inProgress).toBe(false);
    expect(entry.nextStatus).toBeNull();
    expect(entry.nextStatuses).toEqual([]);
  });
});

// ---- S59b 岗位长串压缩：列表只展示首个岗位名 + 等 N 项 ----

describe('岗位长串压缩', () => {
  const LONG_TITLE = '技术管理,经营管理,工程管理,职能管理,贸易方向';

  it('逗号分隔长 title 压缩为「首个岗位名 等 N 项」', () => {
    const entry = entryFromApplication(
      createView({ job: { jobId: 'JOB-001', title: LONG_TITLE, city: '杭州', company: '示例科技' } }),
    );

    expect(entry.title).toBe('技术管理 等 5 项');
    expect(entry.company).toBe('示例科技');
  });

  it('顿号/分号/中文逗号同属分隔符，与岗位池拆分口径一致', () => {
    const entry = entryFromApplication(
      createView({ job: { jobId: 'JOB-001', title: '数据分析，数据研发、数据产品；BI 分析', city: '杭州' } }),
    );

    expect(entry.title).toBe('数据分析 等 4 项');
  });

  it('短 title 不压缩，也不追加「等 N 项」后缀', () => {
    const entry = entryFromApplication(createView());

    expect(entry.title).toBe('前端开发工程师');
  });

  it('首页待办 title 走同一压缩规则，两页展示一致', () => {
    const entry = entryFromTodo(createTodo({ title: LONG_TITLE }));

    expect(entry.title).toBe('技术管理 等 5 项');
    expect(entry.title).toBe(
      entryFromApplication(
        createView({ job: { jobId: 'JOB-001', title: LONG_TITLE, city: '杭州', company: '示例科技' } }),
      ).title,
    );
  });

  it('空串/纯空白 title 回 null，由组件回落展示 jobId，不补造岗位名', () => {
    expect(entryFromApplication(createView({ job: { jobId: 'JOB-001', title: '  ', city: null } })).title).toBeNull();
    expect(entryFromTodo(createTodo({ title: '' })).title).toBeNull();
    expect(entryFromTodo(createTodo({ title: null })).title).toBeNull();
  });
});

describe('entryFromTodo 待办归一', () => {
  it('待办只带既有字段：company/appliedAt/updatedAt 一律 null，不补造时间与公司', () => {
    const entry = entryFromTodo(createTodo());

    expect(entry.id).toBe('APP-0001');
    expect(entry.jobId).toBe('JOB-001');
    expect(entry.title).toBe('前端开发工程师');
    expect(entry.company).toBeNull();
    expect(entry.appliedAt).toBeNull();
    expect(entry.updatedAt).toBeNull();
    expect(entry.resumeVersionName).toBeNull();
    expect(entry.decision).toBeNull();
    expect(entry.nextStatuses).toEqual(['笔试', '已关闭']);
    expect(entry.nextStatus).toBe('笔试');
    expect(entry.actionable).toBe(true);
    expect(entry.terminal).toBe(false);
  });

  it('同一岗位同时出现在投递列表与待办里时，核心字段与判定完全一致（共用同一映射规则）', () => {
    const fromView = entryFromApplication(createView());
    const fromTodo = entryFromTodo(createTodo());

    expect(fromTodo.id).toBe(fromView.id);
    expect(fromTodo.jobId).toBe(fromView.jobId);
    expect(fromTodo.title).toBe(fromView.title);
    expect(fromTodo.status).toBe(fromView.status);
    expect(fromTodo.nextStatuses).toEqual(fromView.nextStatuses);
    expect(fromTodo.nextStatus).toBe(fromView.nextStatus);
    expect(fromTodo.actionable).toBe(fromView.actionable);
    expect(fromTodo.terminal).toBe(fromView.terminal);
  });

  it('buildTrackingEntriesFromTodos 保持入参顺序与条数', () => {
    const entries = buildTrackingEntriesFromTodos([
      createTodo({ applicationId: 'APP-1' }),
      createTodo({ applicationId: 'APP-2' }),
    ]);
    expect(entries.map((entry) => entry.id)).toEqual(['APP-1', 'APP-2']);
  });
});

// ---- S59 默认排序：需要我行动优先，其次更新时间倒序 ----

describe('sortTrackingEntries 默认排序', () => {
  it('待行动记录整体排在终态记录之前，即使终态更新时间更新', () => {
    const entries = [
      entryFromApplication(createView({ id: 'APP-OLD', status: '已投递', updatedAt: '2026-11-01T00:00:00.000Z' })),
      entryFromApplication(createView({ id: 'APP-NEW', status: '已拒绝', updatedAt: '2026-12-10T00:00:00.000Z' })),
    ];

    const sorted = sortTrackingEntries(entries);

    expect(sorted.map((entry) => entry.id)).toEqual(['APP-OLD', 'APP-NEW']);
  });

  it('同为待行动时按更新时间倒序；同为终态时同样按更新时间倒序', () => {
    const entries = [
      entryFromApplication(createView({ id: 'A', status: '已投递', updatedAt: '2026-12-01T00:00:00.000Z' })),
      entryFromApplication(createView({ id: 'B', status: '笔试', updatedAt: '2026-12-05T00:00:00.000Z' })),
      entryFromApplication(createView({ id: 'C', status: '面试中', updatedAt: '2026-12-03T00:00:00.000Z' })),
    ];

    expect(sortTrackingEntries(entries).map((entry) => entry.id)).toEqual(['B', 'C', 'A']);

    const terminal = [
      entryFromApplication(createView({ id: 'X', status: 'Offer', updatedAt: '2026-12-02T00:00:00.000Z' })),
      entryFromApplication(createView({ id: 'Y', status: '已关闭', updatedAt: '2026-12-04T00:00:00.000Z' })),
    ];
    expect(sortTrackingEntries(terminal).map((entry) => entry.id)).toEqual(['Y', 'X']);
  });

  it('缺少更新时间（首页待办数据源）排在有时间的之后，且不抛错', () => {
    const entries = [
      entryFromTodo(createTodo({ applicationId: 'TODO-1' })),
      entryFromApplication(createView({ id: 'VIEW-1', updatedAt: '2026-12-01T00:00:00.000Z' })),
    ];

    expect(sortTrackingEntries(entries).map((entry) => entry.id)).toEqual(['VIEW-1', 'TODO-1']);
    expect(compareTrackingEntries(entries[0], entries[1])).toBeGreaterThan(0);
  });

  it('不修改入参数组顺序，返回新数组', () => {
    const entries = [
      entryFromApplication(createView({ id: 'A', status: '已拒绝', updatedAt: '2026-12-09T00:00:00.000Z' })),
      entryFromApplication(createView({ id: 'B', status: '已投递', updatedAt: '2026-12-01T00:00:00.000Z' })),
    ];
    const original = entries.map((entry) => entry.id);

    const sorted = sortTrackingEntries(entries);

    expect(sorted).not.toBe(entries);
    expect(entries.map((entry) => entry.id)).toEqual(original);
    expect(sorted.map((entry) => entry.id)).toEqual(['B', 'A']);
  });
});

// ---- S59 状态筛选 + 关键词搜索 ----

describe('filterTrackingEntries 状态筛选', () => {
  function mixedEntries() {
    return [
      entryFromApplication(createView({ id: 'PENDING', status: '待投递', appliedAt: null })),
      entryFromApplication(createView({ id: 'APPLIED', status: '已投递' })),
      entryFromApplication(createView({ id: 'OFFER', status: 'Offer' })),
      entryFromApplication(createView({ id: 'REJECTED', status: '已拒绝' })),
      entryFromApplication(createView({ id: 'CLOSED', status: '已关闭' })),
    ];
  }

  it('进行中 = 已投出且未结束（待投递不算进行中）', () => {
    expect(filterTrackingEntries(mixedEntries(), 'active').map((entry) => entry.id)).toEqual(['APPLIED']);
  });

  it('待行动 = 有合法下一步（含尚未投出的待投递）', () => {
    expect(filterTrackingEntries(mixedEntries(), 'actionable').map((entry) => entry.id)).toEqual([
      'PENDING',
      'APPLIED',
    ]);
  });

  it('已终态 = Offer / 已拒绝 / 已关闭', () => {
    expect(filterTrackingEntries(mixedEntries(), 'terminal').map((entry) => entry.id)).toEqual([
      'OFFER',
      'REJECTED',
      'CLOSED',
    ]);
  });

  it('全部 = 不过滤状态，保持入参顺序', () => {
    expect(filterTrackingEntries(mixedEntries(), 'all')).toHaveLength(5);
  });

  it('四档筛选项顺序与文案固定，供界面直接渲染', () => {
    expect(TRACKING_FILTERS.map((option) => option.key)).toEqual([
      'active',
      'actionable',
      'terminal',
      'all',
    ]);
    expect(TRACKING_FILTERS.map((option) => option.label)).toEqual([
      '进行中',
      '待行动',
      '已终态',
      '全部',
    ]);
    for (const option of TRACKING_FILTERS) {
      expect(option.hint.length).toBeGreaterThan(0);
    }
  });
});

describe('matchesTrackingKeyword 关键词搜索', () => {
  it('命中公司、岗位名或岗位 ID', () => {
    const entry = entryFromApplication(createView());

    expect(matchesTrackingKeyword(entry, '示例科技')).toBe(true);
    expect(matchesTrackingKeyword(entry, '前端')).toBe(true);
    expect(matchesTrackingKeyword(entry, 'job-001')).toBe(true);
  });

  it('大小写不敏感、首尾空格忽略；空关键词恒为真', () => {
    const entry = entryFromApplication(createView());

    expect(matchesTrackingKeyword(entry, '  JOB-001  ')).toBe(true);
    expect(matchesTrackingKeyword(entry, '前端开发工程师')).toBe(true);
    expect(matchesTrackingKeyword(entry, '')).toBe(true);
    expect(matchesTrackingKeyword(entry, '   ')).toBe(true);
    expect(matchesTrackingKeyword(entry, '后端')).toBe(false);
  });

  it('首页待办条目没有公司字段时只用岗位名与岗位 ID 匹配，不抛错', () => {
    const entry = entryFromTodo(createTodo({ title: null }));

    expect(matchesTrackingKeyword(entry, '示例科技')).toBe(false);
    expect(matchesTrackingKeyword(entry, 'JOB-001')).toBe(true);
  });

  it('筛选与搜索可叠加：状态命中但关键词不命中时返回空', () => {
    const entries = [
      entryFromApplication(createView({ id: 'A', job: { jobId: 'JOB-001', title: '前端', city: '杭州', company: '示例科技' } })),
      entryFromApplication(createView({ id: 'B', job: { jobId: 'JOB-002', title: '后端', city: '杭州', company: '另一家' } })),
    ];

    expect(
      filterTrackingEntries(entries, 'actionable', '前端').map((entry) => entry.id),
    ).toEqual(['A']);
    expect(filterTrackingEntries(entries, 'terminal', '前端')).toEqual([]);
  });
});

describe('countTrackingEntries 四档计数', () => {
  it('按口径分别统计，all 恒等于条目总数', () => {
    const entries = [
      entryFromApplication(createView({ id: 'P', status: '待投递', appliedAt: null })),
      entryFromApplication(createView({ id: 'A', status: '已投递' })),
      entryFromApplication(createView({ id: 'O', status: 'Offer' })),
      entryFromApplication(createView({ id: 'C', status: '已关闭' })),
    ];

    expect(countTrackingEntries(entries)).toEqual({
      active: 1,
      actionable: 2,
      terminal: 2,
      all: 4,
    });
  });

  it('空列表全部为 0', () => {
    expect(countTrackingEntries([])).toEqual({ active: 0, actionable: 0, terminal: 0, all: 0 });
  });
});

// ---- S59 首页待办预览截断 ----

describe('previewTrackingEntries 待办截断', () => {
  function todos(count) {
    return Array.from({ length: count }, (_, index) =>
      createTodo({ applicationId: `APP-${index + 1}` }),
    );
  }

  it('预览上限默认 3 条，常量对外可见', () => {
    expect(TRACKING_PREVIEW_LIMIT).toBe(3);
  });

  it('0 条：空列表且无溢出', () => {
    const preview = previewTrackingEntries(buildTrackingEntriesFromTodos([]));

    expect(preview.items).toEqual([]);
    expect(preview.totalCount).toBe(0);
    expect(preview.overflowCount).toBe(0);
    expect(preview.truncated).toBe(false);
  });

  it('正好 3 条：全部保留且不截断', () => {
    const preview = previewTrackingEntries(buildTrackingEntriesFromTodos(todos(3)));

    expect(preview.items).toHaveLength(3);
    expect(preview.totalCount).toBe(3);
    expect(preview.overflowCount).toBe(0);
    expect(preview.truncated).toBe(false);
  });

  it('超过 3 条：只留前 3 条，溢出条数用于「还有 N 条，去追踪页处理」', () => {
    const preview = previewTrackingEntries(buildTrackingEntriesFromTodos(todos(5)));

    expect(preview.items.map((entry) => entry.id)).toEqual(['APP-1', 'APP-2', 'APP-3']);
    expect(preview.totalCount).toBe(5);
    expect(preview.overflowCount).toBe(2);
    expect(preview.truncated).toBe(true);
  });

  it('自定义上限生效，非法上限回退默认值', () => {
    const entries = buildTrackingEntriesFromTodos(todos(4));

    expect(previewTrackingEntries(entries, 2).items).toHaveLength(2);
    expect(previewTrackingEntries(entries, 0).items).toHaveLength(TRACKING_PREVIEW_LIMIT);
    expect(previewTrackingEntries(entries, Number.NaN).items).toHaveLength(TRACKING_PREVIEW_LIMIT);
  });
});
