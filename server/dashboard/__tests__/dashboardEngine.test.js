// S9 求职全景仪表盘引擎单测：漏斗/分布/缺口/待办四块口径、空态、降级透传、确定性与不可变。
// 全部为纯函数聚合：不发请求、不碰全局，阈值边界与排序规则逐条手算对齐。
import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import { loadFixture } from '../../scoring/llmClient.js';
import {
  APPLICATION_STATUSES,
  nextStatuses,
  TERMINAL_STATUSES,
} from '../../applications/statusMachine.js';
import { DASHBOARD_ENGINE_VERSION, GAP_SCORE_THRESHOLD } from '../dashboardConstants.js';
import { buildOverview, bucketForScore } from '../dashboardEngine.js';

// ---- 合成数据工厂：精确控制分数阈值与排序场景 ----
function dim(dimension, score, overrides = {}) {
  return {
    dimension,
    score,
    weight: 0.2,
    layer: 'rule',
    rationale: 'synthetic',
    verdict: '部分满足',
    jdQuote: `JD-${dimension}-${score}`,
    candidateQuote: `CV-${dimension}-${score}`,
    deductions: [],
    ...overrides,
  };
}

function match(jobId, totalScore, decision, dimensions) {
  return {
    id: `MATCH-${jobId}`,
    jobId,
    candidateId: 'CAND-TEST',
    engineVersion: 'hybrid-engine/v1',
    dimensions,
    totalScore,
    riskTags: [],
    decision,
    summary: 'synthetic summary',
  };
}

function app(id, jobId, status, updatedAt, note = '') {
  return {
    id,
    jobId,
    candidateId: 'CAND-TEST',
    status,
    appliedAt: null,
    updatedAt,
    note,
  };
}

const FIVE_JOBS = Array.from({ length: 5 }, (_, index) => ({
  id: `JOB-00${index + 1}`,
  title: `岗位${index + 1}`,
  company: `公司${index + 1}`,
  city: '杭州',
}));

// 递归扫描：输出结构禁止 NaN/Infinity（null 是合法的分母为零占位）
function assertNoNonFiniteNumbers(value, path = 'root') {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} 必须是有限数`).toBe(true);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoNonFiniteNumbers(item, `${path}[${index}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      assertNoNonFiniteNumbers(child, `${path}.${key}`);
    }
  }
}

describe('funnel 投递漏斗', () => {
  it('七态按固定顺序计数、total 正确', () => {
    const applications = [
      app('APP-1', 'JOB-001', '待投递', '2026-12-01T00:00:00.000Z'),
      app('APP-2', 'JOB-002', '待投递', '2026-12-01T00:00:00.000Z'),
      app('APP-3', 'JOB-003', '已投递', '2026-12-01T00:00:00.000Z'),
      app('APP-4', 'JOB-004', '笔试', '2026-12-01T00:00:00.000Z'),
      app('APP-5', 'JOB-005', '面试中', '2026-12-01T00:00:00.000Z'),
      app('APP-6', 'JOB-001', 'Offer', '2026-12-01T00:00:00.000Z'),
      app('APP-7', 'JOB-002', '已拒绝', '2026-12-01T00:00:00.000Z'),
      app('APP-8', 'JOB-003', '已关闭', '2026-12-01T00:00:00.000Z'),
    ];
    const overview = buildOverview({ applications, jobs: FIVE_JOBS, matchResults: {} });

    expect(overview.funnel.stages.map((stage) => stage.status)).toEqual(APPLICATION_STATUSES);
    expect(overview.funnel.stages.map((stage) => stage.count)).toEqual([2, 1, 1, 1, 1, 1, 1]);
    expect(overview.funnel.total).toBe(8);
  });

  it('主链相邻转化率手算一致', () => {
    const applications = [
      app('APP-1', 'JOB-001', '待投递', '2026-12-01T00:00:00.000Z'),
      app('APP-2', 'JOB-002', '待投递', '2026-12-01T00:00:00.000Z'),
      app('APP-3', 'JOB-003', '已投递', '2026-12-01T00:00:00.000Z'),
      app('APP-4', 'JOB-004', '笔试', '2026-12-01T00:00:00.000Z'),
      app('APP-5', 'JOB-005', '面试中', '2026-12-01T00:00:00.000Z'),
      app('APP-6', 'JOB-001', 'Offer', '2026-12-01T00:00:00.000Z'),
    ];
    const { conversions } = buildOverview({ applications, jobs: FIVE_JOBS, matchResults: {} }).funnel;

    expect(conversions.map((item) => `${item.from}->${item.to}`)).toEqual([
      '待投递->已投递',
      '已投递->笔试',
      '笔试->面试中',
      '面试中->Offer',
    ]);
    // 1/2、1/1、1/1、1/1
    expect(conversions.map((item) => item.rate)).toEqual([0.5, 1, 1, 1]);
    expect(conversions.every((item) => item.denominatorZero === false)).toBe(true);
  });

  it('分母为 0：rate 置 null 且 denominatorZero=true，不出 NaN/Infinity', () => {
    // 只有「笔试」态有记录：待投递=0、已投递=0
    const applications = [app('APP-1', 'JOB-001', '笔试', '2026-12-01T00:00:00.000Z')];
    const { funnel } = buildOverview({ applications, jobs: FIVE_JOBS, matchResults: {} });

    expect(funnel.conversions[0]).toMatchObject({ from: '待投递', to: '已投递', rate: null, denominatorZero: true });
    expect(funnel.conversions[1]).toMatchObject({ from: '已投递', to: '笔试', rate: null, denominatorZero: true });
    // 笔试→面试中：分母为 1、分子为 0，rate=0（合法的零转化，不是 null）
    expect(funnel.conversions[2]).toMatchObject({ from: '笔试', to: '面试中', rate: 0, denominatorZero: false });
    // 面试中→Offer：分母为 0 → null
    expect(funnel.conversions[3]).toMatchObject({ rate: null, denominatorZero: true });
    assertNoNonFiniteNumbers(funnel);
  });
});

describe('scoreDistribution 分数与档位分布', () => {
  it('五岗分桶正确、decisionCounts 与输入一致且按计数降序', () => {
    const matchResults = {
      'JOB-001': match('JOB-001', 95, '冲刺', [dim('d1HardGate', 95)]),
      'JOB-002': match('JOB-002', 80, '匹配', [dim('d1HardGate', 80)]),
      'JOB-003': match('JOB-003', 75, '匹配', [dim('d1HardGate', 75)]),
      'JOB-004': match('JOB-004', 74, '保底', [dim('d1HardGate', 74)]),
      'JOB-005': match('JOB-005', 50, '不建议', [dim('d1HardGate', 50)]),
    };
    const distribution = buildOverview({ applications: [], jobs: FIVE_JOBS, matchResults }).scoreDistribution;

    expect(distribution.matchedJobCount).toBe(5);
    expect(distribution.missingJobIds).toEqual([]);
    expect(distribution.bucketCounts.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['high', 1],
      ['mid', 2],
      ['low', 2],
    ]);
    expect(new Map(distribution.decisionCounts.map((item) => [item.decision, item.count]))).toEqual(
      new Map([
        ['匹配', 2],
        ['冲刺', 1],
        ['保底', 1],
        ['不建议', 1],
      ]),
    );
    // 排序确定性：计数高的在前，平分按文案字典序
    expect(distribution.decisionCounts[0]).toEqual({ decision: '匹配', count: 2 });
    expect(distribution.jobScores.every((row) => row.available)).toBe(true);
  });

  it('缺失 matchResult 的岗位走空态行，不报错且计入 missingJobIds', () => {
    const matchResults = {
      'JOB-001': match('JOB-001', 91, '冲刺', [dim('d1HardGate', 91)]),
    };
    const distribution = buildOverview({ applications: [], jobs: FIVE_JOBS, matchResults }).scoreDistribution;

    expect(distribution.matchedJobCount).toBe(1);
    expect(distribution.missingJobIds).toEqual(['JOB-002', 'JOB-003', 'JOB-004', 'JOB-005']);
    const missingRow = distribution.jobScores.find((row) => row.jobId === 'JOB-003');
    expect(missingRow).toMatchObject({
      available: false,
      totalScore: null,
      decision: null,
      bucket: null,
      title: '岗位3',
    });
    // 空态岗不参与分桶与档位计数
    expect(distribution.bucketCounts.map((bucket) => bucket.count)).toEqual([1, 0, 0]);
  });

  it('bucketForScore 边界：90/75/74 各归其位', () => {
    expect(bucketForScore(100)).toBe('high');
    expect(bucketForScore(90)).toBe('high');
    expect(bucketForScore(89)).toBe('mid');
    expect(bucketForScore(75)).toBe('mid');
    expect(bucketForScore(74)).toBe('low');
    expect(bucketForScore(0)).toBe('low');
  });
});

describe('capabilityGaps 能力缺口', () => {
  it('阈值边界：等于 70 不计、低于 70 计', () => {
    const matchResults = {
      'JOB-001': match('JOB-001', 60, '保底', [
        dim('d1HardGate', GAP_SCORE_THRESHOLD),
        dim('d2Skill', GAP_SCORE_THRESHOLD - 1),
      ]),
    };
    const gaps = buildOverview({ applications: [], jobs: FIVE_JOBS.slice(0, 1), matchResults }).capabilityGaps;

    expect(gaps.map((gap) => gap.dimension)).toEqual(['d2Skill']);
    expect(gaps[0].occurrenceCount).toBe(1);
    expect(gaps[0].avgScore).toBe(69);
  });

  it('按 occurrenceCount 降序、再按 avgScore 升序排序', () => {
    const matchResults = {
      // d2Skill 在三个岗位低分：60/40/50 → 出现 3 次、均值 50
      'JOB-001': match('JOB-001', 50, '不建议', [
        dim('d2Skill', 60),
        dim('d1HardGate', 65),
        dim('d3Experience', 68),
      ]),
      'JOB-002': match('JOB-002', 40, '不建议', [dim('d2Skill', 40), dim('d1HardGate', 55)]),
      'JOB-003': match('JOB-003', 55, '保底', [dim('d2Skill', 50), dim('d1HardGate', 45)]),
    };
    const gaps = buildOverview({ applications: [], jobs: FIVE_JOBS.slice(0, 3), matchResults }).capabilityGaps;

    // d2Skill 与 d1HardGate 均出现 3 次：按 avgScore 升序，d2(均值 50) 在 d1(均值 55) 之前；d3 仅 1 次垫后
    expect(gaps.map((gap) => gap.dimension)).toEqual(['d2Skill', 'd1HardGate', 'd3Experience']);
    expect(gaps[0]).toMatchObject({ occurrenceCount: 3, avgScore: 50 });
    expect(gaps[1]).toMatchObject({ dimension: 'd1HardGate', occurrenceCount: 3, avgScore: 55 });
  });

  it('同出现次数时 avgScore 低者优先，再平分按 DIMENSION_ORDER', () => {
    const matchResults = {
      'JOB-001': match('JOB-001', 50, '不建议', [dim('d2Skill', 40), dim('d3Experience', 60)]),
    };
    const gaps = buildOverview({ applications: [], jobs: FIVE_JOBS.slice(0, 1), matchResults }).capabilityGaps;
    // 各出现 1 次：d2Skill(40) 在 d3Experience(60) 之前
    expect(gaps.map((gap) => gap.dimension)).toEqual(['d2Skill', 'd3Experience']);
  });

  it('evidenceHints 为传入的真实原文子串且每维度最多 3 条，jobs 列全量岗位', () => {
    const matchResults = {};
    for (let index = 0; index < 4; index += 1) {
      const jobId = `JOB-00${index + 1}`;
      matchResults[jobId] = match(jobId, 50, '不建议', [
        dim('d2Skill', 60, { jdQuote: `JD 原文 ${jobId}`, candidateQuote: `简历原文 ${jobId}` }),
      ]);
    }
    const gaps = buildOverview({ applications: [], jobs: FIVE_JOBS.slice(0, 4), matchResults }).capabilityGaps;
    const d2 = gaps.find((gap) => gap.dimension === 'd2Skill');

    expect(d2.occurrenceCount).toBe(4);
    expect(d2.jobs).toEqual(['JOB-001', 'JOB-002', 'JOB-003', 'JOB-004']);
    expect(d2.evidenceHints).toHaveLength(3);
    for (const hint of d2.evidenceHints) {
      expect(hint.jdQuote.startsWith('JD 原文 ')).toBe(true);
      expect(hint.candidateQuote.startsWith('简历原文 ')).toBe(true);
      // 引擎只做透传：hint 与对应岗位卡片原文严格相等
      const card = matchResults[hint.jobId].dimensions[0];
      expect(hint.jdQuote).toBe(card.jdQuote);
      expect(hint.candidateQuote).toBe(card.candidateQuote);
    }
  });
});

describe('todos 待办清单', () => {
  it('仅含非终态记录，nextStatuses 与状态机完全一致，按 updatedAt 倒序', () => {
    const applications = [
      app('APP-1', 'JOB-001', '面试中', '2026-12-01T00:00:00.000Z', '一'),
      app('APP-2', 'JOB-002', '笔试', '2026-12-03T00:00:00.000Z', '二'),
      app('APP-3', 'JOB-003', '待投递', '2026-12-05T00:00:00.000Z', '三'),
      app('APP-4', 'JOB-004', 'Offer', '2026-12-06T00:00:00.000Z', '终态1'),
      app('APP-5', 'JOB-005', '已拒绝', '2026-12-07T00:00:00.000Z', '终态2'),
    ];
    const todos = buildOverview({ applications, jobs: FIVE_JOBS, matchResults: {} }).todos;

    // 三条非终态（面试中/笔试/待投递），两条终态被过滤
    expect(todos).toHaveLength(3);
    // updatedAt 倒序：APP-3(12-05) → APP-2(12-03) → APP-1(12-01)
    expect(todos.map((todo) => todo.applicationId)).toEqual(['APP-3', 'APP-2', 'APP-1']);
    for (const todo of todos) {
      expect(TERMINAL_STATUSES).not.toContain(todo.status);
      expect(todo.nextStatuses).toEqual(nextStatuses(todo.status));
      expect(todo.title).toBe(`岗位${todo.jobId.slice(-1)}`);
    }
    const pending = todos.find((todo) => todo.applicationId === 'APP-3');
    expect(pending.nextStatuses).toEqual(['已投递', '已关闭']);
  });

  it('终态记录的 nextStatuses 为空且自身不出现；空 store 时待办为空数组', () => {
    const applications = [
      app('APP-1', 'JOB-001', '已关闭', '2026-12-01T00:00:00.000Z'),
      app('APP-2', 'JOB-002', 'Offer', '2026-12-02T00:00:00.000Z'),
    ];
    const overview = buildOverview({ applications, jobs: FIVE_JOBS, matchResults: {} });
    expect(overview.todos).toEqual([]);
    expect(nextStatuses('Offer')).toEqual([]);
  });
});

describe('空 store 与降级透传', () => {
  it('全空输入返回全零值结构且不抛错', () => {
    const overview = buildOverview({});

    expect(overview.engineVersion).toBe(DASHBOARD_ENGINE_VERSION);
    expect(overview.funnel.total).toBe(0);
    expect(overview.funnel.stages.map((stage) => stage.count)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(overview.funnel.conversions.every((item) => item.rate === null && item.denominatorZero)).toBe(true);
    expect(overview.scoreDistribution.jobScores).toEqual([]);
    expect(overview.scoreDistribution.bucketCounts.map((bucket) => bucket.count)).toEqual([0, 0, 0]);
    expect(overview.scoreDistribution.decisionCounts).toEqual([]);
    expect(overview.capabilityGaps).toEqual([]);
    expect(overview.todos).toEqual([]);
    expect(overview.overallDegraded).toBe(false);
    assertNoNonFiniteNumbers(overview);
  });

  it('overallDegraded 随注入的 degradedJobIds 透传', () => {
    const withoutDegrade = buildOverview({ applications: [], jobs: FIVE_JOBS, matchResults: {} });
    expect(withoutDegrade.overallDegraded).toBe(false);

    const withDegrade = buildOverview({
      applications: [],
      jobs: FIVE_JOBS,
      matchResults: {},
      degradedJobIds: ['JOB-002', 'JOB-004'],
    });
    expect(withDegrade.overallDegraded).toBe(true);
  });
});

describe('纯函数确定性与不可变', () => {
  it('同输入连跑两次 deep equal', () => {
    const applications = [
      app('APP-1', 'JOB-001', '待投递', '2026-12-01T00:00:00.000Z'),
      app('APP-2', 'JOB-002', '面试中', '2026-12-02T00:00:00.000Z'),
    ];
    const matchResults = {
      'JOB-001': match('JOB-001', 91, '冲刺', [dim('d2Skill', 60), dim('d1HardGate', 95)]),
      'JOB-002': match('JOB-002', 53, '不建议', [dim('d1HardGate', 30), dim('d2Skill', 24)]),
    };
    const input = { applications, jobs: FIVE_JOBS.slice(0, 2), matchResults };
    expect(buildOverview(input)).toEqual(buildOverview(input));
  });

  it('引擎不修改传入的 applications/matchResults', () => {
    const applications = [app('APP-1', 'JOB-001', '待投递', '2026-12-01T00:00:00.000Z')];
    const matchResults = {
      'JOB-001': match('JOB-001', 91, '冲刺', [dim('d2Skill', 60)]),
    };
    const beforeApps = JSON.stringify(applications);
    const beforeMatches = JSON.stringify(matchResults);

    buildOverview({ applications, jobs: FIVE_JOBS.slice(0, 1), matchResults });

    expect(JSON.stringify(applications)).toBe(beforeApps);
    expect(JSON.stringify(matchResults)).toBe(beforeMatches);
  });
});

describe('真实 fixture 集成口径（五岗离线快照）', () => {
  it('能力缺口与手算值一致，证据均为对应岗位 JD 原文真实子串', () => {
    const matchResults = {};
    for (const job of jobs) {
      matchResults[job.id] = loadFixture(job.id);
    }
    const overview = buildOverview({ applications: [], jobs, matchResults });
    const gaps = overview.capabilityGaps;

    // 手算：d2Skill 四岗缺口（64/66/24/58，均值 53）；d1HardGate 两岗（60/30，均值 45）；
    // d3Experience 两岗（62/45，均值 53.5）；d5RiskFit 最低 70（等于阈值不计）
    expect(gaps.map((gap) => gap.dimension)).toEqual(['d2Skill', 'd1HardGate', 'd3Experience']);
    expect(gaps[0]).toMatchObject({ occurrenceCount: 4, avgScore: 53 });
    expect(gaps[1]).toMatchObject({ dimension: 'd1HardGate', occurrenceCount: 2, avgScore: 45 });
    expect(gaps[2]).toMatchObject({ dimension: 'd3Experience', occurrenceCount: 2, avgScore: 53.5 });

    // 分桶手算：high 1（91）、mid 1（88）、low 3（74/53/74）
    expect(overview.scoreDistribution.bucketCounts.map((bucket) => bucket.count)).toEqual([1, 1, 3]);
    expect(overview.scoreDistribution.matchedJobCount).toBe(5);

    // 证据真实性：每条 hint 的 jdQuote 必须是对应岗位 jdRawText 的子串
    const jobById = new Map(jobs.map((job) => [job.id, job]));
    for (const gap of gaps) {
      expect(gap.evidenceHints.length).toBeLessThanOrEqual(3);
      for (const hint of gap.evidenceHints) {
        expect(jobById.get(hint.jobId).jdRawText.includes(hint.jdQuote)).toBe(true);
      }
    }
    assertNoNonFiniteNumbers(overview);
  });
});
