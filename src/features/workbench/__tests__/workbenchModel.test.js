// S13 工作台首页视图模型纯逻辑测试：node 环境，不依赖 DOM/localStorage；
// 沿用 sidebarCollapse.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  WORKBENCH_CTAS,
  WORKBENCH_TODO_LIMIT,
  buildWorkbenchModel,
  getProgressPercent,
} from '../workbenchModel';
import { createInitialState, markStep } from '../../onboarding/onboardingStore';
import { HOME_NAV_ITEM, NAV_DUTY_MAX_LENGTH, NAV_GROUPS } from '../../../app/navConfig';

function createTodo(overrides = {}) {
  return {
    applicationId: 'APP-001',
    jobId: 'JOB-001',
    title: '示例岗位',
    status: '已投递',
    nextStatuses: ['笔试', '面试中'],
    note: '',
    ...overrides,
  };
}

function createOverview(overrides = {}) {
  return {
    engineVersion: 'test-engine-v1',
    funnel: { stages: [], total: 3, conversions: [] },
    scoreDistribution: {
      jobScores: [],
      bucketCounts: [],
      decisionCounts: [],
      matchedJobCount: 2,
      missingJobIds: [],
    },
    capabilityGaps: [
      {
        dimension: 'd2Skill',
        occurrenceCount: 1,
        avgScore: 62.5,
        jobs: ['JOB-001'],
        evidenceHints: [],
      },
    ],
    todos: [],
    overallDegraded: false,
    ...overrides,
  };
}

function metricByKey(model, key) {
  return model.metrics.find((metric) => metric.key === key);
}

describe('buildWorkbenchModel 四类指标聚合', () => {
  it('正常 overview 下四项指标取值与真实字段一致', () => {
    const overview = createOverview({
      todos: [createTodo({ applicationId: 'APP-001' }), createTodo({ applicationId: 'APP-002' })],
    });
    const model = buildWorkbenchModel(overview, createInitialState());

    expect(metricByKey(model, 'applicationsTotal').value).toBe(3);
    expect(metricByKey(model, 'todoCount').value).toBe(2);
    expect(metricByKey(model, 'matchedJobCount').value).toBe(2);
    expect(metricByKey(model, 'capabilityGapCount').value).toBe(1);
  });

  it('零值（funnel.total=0、matchedJobCount=0、capabilityGaps=[]、todos=[]）统一显示 0 且不出 NaN', () => {
    const overview = createOverview({
      funnel: { stages: [], total: 0, conversions: [] },
      scoreDistribution: {
        jobScores: [],
        bucketCounts: [],
        decisionCounts: [],
        matchedJobCount: 0,
        missingJobIds: [],
      },
      capabilityGaps: [],
      todos: [],
    });
    const model = buildWorkbenchModel(overview, createInitialState());

    for (const metric of model.metrics) {
      expect(metric.value).toBe(0);
      expect(Number.isFinite(metric.value)).toBe(true);
    }
    expect(model.todos.totalCount).toBe(0);
    expect(model.todos.items).toEqual([]);
    expect(model.todos.truncated).toBe(false);
  });

  it('源字段运行时缺失时兜底为 0/空数组，不返回 undefined 或 NaN', () => {
    const model = buildWorkbenchModel({}, createInitialState());

    for (const metric of model.metrics) {
      expect(metric.value).toBe(0);
      expect(Number.isFinite(metric.value)).toBe(true);
    }
    expect(model.todos.items).toEqual([]);
    expect(model.todos.totalCount).toBe(0);
  });
});

describe('buildWorkbenchModel 待办截断', () => {
  it('todos 为空数组：走空态数据，无截断', () => {
    const model = buildWorkbenchModel(createOverview({ todos: [] }), createInitialState());
    expect(model.todos.items).toHaveLength(0);
    expect(model.todos.totalCount).toBe(0);
    expect(model.todos.overflowCount).toBe(0);
    expect(model.todos.truncated).toBe(false);
  });

  it('todos 正好 3 条：全部保留且不截断', () => {
    const todos = Array.from({ length: WORKBENCH_TODO_LIMIT }, (_, index) =>
      createTodo({ applicationId: `APP-${index + 1}` }),
    );
    const model = buildWorkbenchModel(createOverview({ todos }), createInitialState());
    expect(WORKBENCH_TODO_LIMIT).toBe(3);
    expect(model.todos.items).toHaveLength(3);
    expect(model.todos.totalCount).toBe(3);
    expect(model.todos.overflowCount).toBe(0);
    expect(model.todos.truncated).toBe(false);
  });

  it('todos 超过 3 条：只保留前 3 条并返回真实总数、溢出条数与截断标记', () => {
    const todos = Array.from({ length: 7 }, (_, index) =>
      createTodo({ applicationId: `APP-${index + 1}` }),
    );
    const model = buildWorkbenchModel(createOverview({ todos }), createInitialState());
    expect(model.todos.items).toHaveLength(3);
    expect(model.todos.items[0].id).toBe('APP-1');
    expect(model.todos.items[2].id).toBe('APP-3');
    expect(model.todos.totalCount).toBe(7);
    expect(model.todos.overflowCount).toBe(4);
    expect(model.todos.truncated).toBe(true);
  });

  it('待办条目复用追踪页同一份 TrackingEntry：带 id/nextStatus/actionable，可直接深链同一列表', () => {
    const model = buildWorkbenchModel(
      createOverview({ todos: [createTodo()] }),
      createInitialState(),
    );
    const [entry] = model.todos.items;

    expect(entry.id).toBe('APP-001');
    expect(entry.jobId).toBe('JOB-001');
    expect(entry.nextStatus).toBe('笔试');
    expect(entry.nextStatuses).toEqual(['笔试', '面试中']);
    expect(entry.actionable).toBe(true);
    expect(entry.terminal).toBe(false);
  });
});

describe('buildWorkbenchModel 指标跳转参数', () => {
  it('投递相关两张卡带状态筛选，分析类两张卡保持只读（filter 为 null）', () => {
    const model = buildWorkbenchModel(createOverview(), createInitialState());
    const filterByKey = Object.fromEntries(model.metrics.map((metric) => [metric.key, metric.filter]));

    expect(filterByKey.applicationsTotal).toBe('all');
    expect(filterByKey.todoCount).toBe('actionable');
    expect(filterByKey.matchedJobCount).toBeNull();
    expect(filterByKey.capabilityGapCount).toBeNull();
  });

  it('四张指标卡文案与追踪页去重：标签不再是追踪页的看板术语', () => {
    const model = buildWorkbenchModel(createOverview(), createInitialState());
    const labels = model.metrics.map((metric) => metric.label);

    expect(labels).toEqual(['投递总量', '待推进待办', '匹配岗位', '能力缺口']);
    for (const metric of model.metrics) {
      expect(metric.label).not.toContain('七态');
      expect(metric.hint.length).toBeGreaterThan(0);
    }
  });
});

describe('buildWorkbenchModel 建议下一步 CTA 映射', () => {
  function suggestedTabs(model) {
    return model.ctas.filter((cta) => cta.suggested).map((cta) => cta.tab);
  }

  it('四步均未完成：建议下一步高亮简历解析（resume），进度 0/4', () => {
    const model = buildWorkbenchModel(createOverview(), createInitialState());
    expect(model.nextStepTab).toBe('resume');
    expect(suggestedTabs(model)).toEqual(['resume']);
    expect(model.progress).toEqual({ done: 0, total: 4, allDone: false });
    expect(model.progressPercent).toBe(0);
  });

  it('仅完成 s1：建议下一步高亮岗位池（jobs）', () => {
    const state = markStep(createInitialState(), 's1_resume');
    const model = buildWorkbenchModel(createOverview(), state);
    expect(model.nextStepTab).toBe('jobs');
    expect(suggestedTabs(model)).toEqual(['jobs']);
    expect(model.progress.done).toBe(1);
  });

  it('完成 s1+s2：建议下一步高亮决策集群（cluster）', () => {
    let state = markStep(createInitialState(), 's1_resume');
    state = markStep(state, 's2_evidence');
    const model = buildWorkbenchModel(createOverview(), state);
    expect(model.nextStepTab).toBe('cluster');
    expect(suggestedTabs(model)).toEqual(['cluster']);
  });

  it('完成 s1+s2+s3：建议下一步高亮投递追踪（applications）', () => {
    let state = markStep(createInitialState(), 's1_resume');
    state = markStep(state, 's2_evidence');
    state = markStep(state, 's3_cluster');
    const model = buildWorkbenchModel(createOverview(), state);
    expect(model.nextStepTab).toBe('applications');
    expect(suggestedTabs(model)).toEqual(['applications']);
    expect(model.progressPercent).toBe(75);
  });

  it('四步全部完成（allDone）：无下一步落点，任何 CTA 都不高亮，进度 100%', () => {
    let state = createInitialState();
    state = markStep(state, 's1_resume');
    state = markStep(state, 's2_evidence');
    state = markStep(state, 's3_cluster');
    state = markStep(state, 's4_track');
    const model = buildWorkbenchModel(createOverview(), state);
    expect(model.nextStepTab).toBeNull();
    expect(suggestedTabs(model)).toEqual([]);
    expect(model.progress.allDone).toBe(true);
    expect(model.progressPercent).toBe(100);
  });

  it('CTA 静态配置覆盖五个现有功能且每张卡字段完整', () => {
    expect(WORKBENCH_CTAS.map((cta) => cta.tab)).toEqual([
      'resume',
      'jobs',
      'cluster',
      'compare',
      'applications',
    ]);
    for (const cta of WORKBENCH_CTAS) {
      expect(typeof cta.title).toBe('string');
      expect(cta.title.length).toBeGreaterThan(0);
      expect(typeof cta.desc).toBe('string');
      expect(cta.desc.length).toBeGreaterThan(0);
    }
  });
});

describe('buildWorkbenchModel 降级标识透传', () => {
  it('overallDegraded=true 时模型 degraded 为 true', () => {
    const model = buildWorkbenchModel(createOverview({ overallDegraded: true }), createInitialState());
    expect(model.degraded).toBe(true);
  });

  it('overallDegraded=false 时模型 degraded 为 false', () => {
    const model = buildWorkbenchModel(createOverview({ overallDegraded: false }), createInitialState());
    expect(model.degraded).toBe(false);
  });
});

describe('getProgressPercent 零分母安全', () => {
  it('total 为 0 时返回 0 而非 NaN/Infinity', () => {
    expect(getProgressPercent(0, 0)).toBe(0);
  });

  it('常规比例四舍五入为整数百分比', () => {
    expect(getProgressPercent(2, 4)).toBe(50);
    expect(getProgressPercent(3, 4)).toBe(75);
  });
});

// ---- S39 首次进入认知减负：入口白话解释与首屏「现在做这一步」 ----

function allNavItems() {
  return [HOME_NAV_ITEM, ...NAV_GROUPS.flatMap((group) => group.items)];
}

describe('S39 入口白话解释长度上限', () => {
  it('七个入口全部保留，duty 非空且不超过上限字数', () => {
    const items = allNavItems();
    expect(items).toHaveLength(7);
    for (const item of items) {
      expect(item.duty.trim().length).toBeGreaterThan(0);
      expect(item.duty.length).toBeLessThanOrEqual(NAV_DUTY_MAX_LENGTH);
    }
  });

  it('决策集群入口用白话同时解释「五角色」与「门禁」，不再只抛术语', () => {
    const cluster = allNavItems().find((item) => item.key === 'cluster');
    expect(cluster).toBeDefined();
    expect(cluster.duty).toContain('五角色');
    expect(cluster.duty).toContain('门禁');
    expect(cluster.duty.length).toBeLessThanOrEqual(NAV_DUTY_MAX_LENGTH);
  });

  it('首页快速开始五卡的 plain 与侧栏同源且同样不超过上限', () => {
    expect(WORKBENCH_CTAS).toHaveLength(5);
    for (const cta of WORKBENCH_CTAS) {
      const navItem = allNavItems().find((item) => item.key === cta.tab);
      expect(navItem).toBeDefined();
      expect(cta.plain).toBe(navItem.duty);
      expect(cta.plain.length).toBeLessThanOrEqual(NAV_DUTY_MAX_LENGTH);
    }
  });
});

describe('S39 buildNextAction 首屏动作', () => {
  /** 四步逐步推进，用于遍历全部使命阶段 */
  const STEP_STATES = [
    { label: '四步未开始', state: createInitialState(), tab: 'resume', title: '简历解析' },
    { label: '完成 s1', state: markStep(createInitialState(), 's1_resume'), tab: 'jobs', title: '岗位池' },
    {
      label: '完成 s1+s2',
      state: markStep(markStep(createInitialState(), 's1_resume'), 's2_evidence'),
      tab: 'cluster',
      title: '决策集群',
    },
    {
      label: '完成 s1+s2+s3',
      state: markStep(
        markStep(markStep(createInitialState(), 's1_resume'), 's2_evidence'),
        's3_cluster',
      ),
      tab: 'applications',
      title: '投递追踪',
    },
  ];

  it('每个未完成阶段都给出与 nextStepTab 一致的落点、标题与可点按钮文案', () => {
    for (const stepState of STEP_STATES) {
      const model = buildWorkbenchModel(createOverview(), stepState.state);
      expect(model.nextStepTab).toBe(stepState.tab);
      expect(model.nextAction.tab).toBe(stepState.tab);
      expect(model.nextAction.title).toBe(stepState.title);
      expect(model.nextAction.allDone).toBe(false);
      expect(model.nextAction.stepKey).not.toBeNull();
      expect(model.nextAction.actionLabel).toContain('去');
      expect(model.nextAction.action.length).toBeGreaterThan(0);
    }
  });

  it('四步全部完成：不做死胡同，收尾动作仍落到投递追踪', () => {
    let state = createInitialState();
    state = markStep(state, 's1_resume');
    state = markStep(state, 's2_evidence');
    state = markStep(state, 's3_cluster');
    state = markStep(state, 's4_track');

    const model = buildWorkbenchModel(createOverview(), state);
    expect(model.nextStepTab).toBeNull();
    expect(model.nextAction.allDone).toBe(true);
    expect(model.nextAction.stepKey).toBeNull();
    expect(model.nextAction.tab).toBe('applications');
    expect(model.nextAction.actionLabel.length).toBeGreaterThan(0);
    expect(model.nextAction.action.length).toBeGreaterThan(0);
  });

  it('首屏动作永远是短句：plain ≤ 上限、action 不超过 40 字，且来源字段与待办无关', () => {
    const states = [...STEP_STATES.map((item) => item.state)];
    let allDone = createInitialState();
    for (const key of ['s1_resume', 's2_evidence', 's3_cluster', 's4_track']) {
      allDone = markStep(allDone, key);
    }
    states.push(allDone);

    for (const state of states) {
      // 首屏动作即便 overview 完全没有待办也必须可渲染，说明它不读 todos
      const model = buildWorkbenchModel(createOverview({ todos: [] }), state);
      expect(model.nextAction.plain.length).toBeLessThanOrEqual(NAV_DUTY_MAX_LENGTH);
      expect(model.nextAction.action.trim().length).toBeGreaterThan(0);
      expect(model.nextAction.action.length).toBeLessThanOrEqual(40);
      expect(model.nextAction.actionLabel.trim().length).toBeGreaterThan(0);
    }
  });
});
