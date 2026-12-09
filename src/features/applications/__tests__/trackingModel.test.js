// S19 投递追踪纯函数测试：node 环境，无 React 渲染、不触网、不碰存储。
// 沿用 workbenchModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  buildTrackingKpi,
  deriveTimeline,
  splitByTerminal,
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

describe('splitByTerminal 终态拆分', () => {
  it('按终态正确分组：Offer/已拒绝/已关闭进 terminal，其余进 active', () => {
    const items = [
      { id: 'A', status: '面试中' },
      { id: 'B', status: 'Offer' },
      { id: 'C', status: '待投递' },
      { id: 'D', status: '已拒绝' },
      { id: 'E', status: '已关闭' },
    ];

    const { active, terminal } = splitByTerminal(items);

    expect(active.map((item) => item.id)).toEqual(['A', 'C']);
    expect(terminal.map((item) => item.id)).toEqual(['B', 'D', 'E']);
  });

  it('保持入参原顺序，函数内部不做重排', () => {
    const items = [
      { id: 'A', status: '已关闭' },
      { id: 'B', status: '待投递' },
      { id: 'C', status: 'Offer' },
      { id: 'D', status: '笔试' },
    ];

    const { active, terminal } = splitByTerminal(items);

    expect(active.map((item) => item.id)).toEqual(['B', 'D']);
    expect(terminal.map((item) => item.id)).toEqual(['A', 'C']);
  });

  it('空数组返回双空数组且不抛错', () => {
    const result = splitByTerminal([]);
    expect(result).toEqual({ active: [], terminal: [] });
  });
});

describe('buildTrackingKpi 四张统计卡', () => {
  function createOverview(overrides = {}) {
    return {
      engineVersion: 'test-engine-v1',
      funnel: {
        stages: [
          { status: '待投递', count: 1 },
          { status: '已投递', count: 2 },
          { status: '笔试', count: 1 },
          { status: '面试中', count: 1 },
          { status: 'Offer', count: 1 },
          { status: '已拒绝', count: 1 },
          { status: '已关闭', count: 1 },
        ],
        total: 8,
        conversions: [],
      },
      scoreDistribution: {
        jobScores: [],
        bucketCounts: [],
        decisionCounts: [],
        matchedJobCount: 0,
        missingJobIds: [],
      },
      capabilityGaps: [],
      todos: [
        { applicationId: 'APP-0001', nextStatuses: ['笔试'] },
        { applicationId: 'APP-0002', nextStatuses: ['已关闭'] },
      ],
      overallDegraded: false,
      ...overrides,
    };
  }

  it('正常 overview：四张卡取值与口径一致（总量/进行中/已终态/待办）', () => {
    const kpis = buildTrackingKpi(createOverview());
    const byKey = Object.fromEntries(kpis.map((kpi) => [kpi.key, kpi]));

    expect(byKey.total.value).toBe(8);
    // 终态 = Offer 1 + 已拒绝 1 + 已关闭 1 = 3；进行中 = 8 - 3 = 5
    expect(byKey.terminal.value).toBe(3);
    expect(byKey.active.value).toBe(5);
    expect(byKey.todo.value).toBe(2);
    expect(kpis.map((kpi) => kpi.key)).toEqual(['total', 'active', 'terminal', 'todo']);
    for (const kpi of kpis) {
      expect(typeof kpi.label).toBe('string');
      expect(kpi.label.length).toBeGreaterThan(0);
      expect(typeof kpi.hint).toBe('string');
      expect(kpi.hint.length).toBeGreaterThan(0);
    }
  });

  it('零值 overview：四张卡全部为 0 且均为有限数，无 NaN/undefined', () => {
    const zeroOverview = createOverview({
      funnel: {
        stages: [
          { status: '待投递', count: 0 },
          { status: '已投递', count: 0 },
          { status: '笔试', count: 0 },
          { status: '面试中', count: 0 },
          { status: 'Offer', count: 0 },
          { status: '已拒绝', count: 0 },
          { status: '已关闭', count: 0 },
        ],
        total: 0,
        conversions: [],
      },
      todos: [],
    });

    for (const kpi of buildTrackingKpi(zeroOverview)) {
      expect(kpi.value).toBe(0);
      expect(Number.isFinite(kpi.value)).toBe(true);
    }
  });

  it('运行时字段缺失/非法值：统一回退 0，不返回 NaN/undefined，active 不为负', () => {
    const kpis = buildTrackingKpi({});
    for (const kpi of kpis) {
      expect(kpi.value).toBe(0);
      expect(Number.isFinite(kpi.value)).toBe(true);
    }

    const inconsistent = createOverview({
      funnel: { stages: [{ status: 'Offer', count: 9 }], total: 3, conversions: [] },
    });
    const byKey = Object.fromEntries(buildTrackingKpi(inconsistent).map((kpi) => [kpi.key, kpi]));
    expect(byKey.total.value).toBe(3);
    expect(byKey.terminal.value).toBe(9);
    expect(byKey.active.value).toBe(0);
  });
});
