// S24 岗位池表格化视图模型测试：node 环境，无 React 渲染、不触网、不碰存储。
// 沿用 trackingModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  buildJobRow,
  buildJobTableStats,
  paginateRows,
  resolveDeadlineStatus,
  PAGE_SIZE,
} from '../jobTableModel';

function makeJob(overrides = {}) {
  return {
    id: 'JOB-000',
    company: '测试科技有限公司',
    title: '数据分析岗',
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

function makeRows(count) {
  return Array.from({ length: count }, (_, index) =>
    buildJobRow(makeJob({ id: `JOB-${index + 1}` })),
  );
}

describe('buildJobTableStats 三项统计', () => {
  it('空数组：三项计数全部为 0，不返回 NaN/undefined', () => {
    const stats = buildJobTableStats([]);
    expect(stats).toEqual({ total: 0, cohort2027: 0, bachelorReachable: 0 });
    expect(Number.isFinite(stats.total)).toBe(true);
    expect(Number.isFinite(stats.cohort2027)).toBe(true);
    expect(Number.isFinite(stats.bachelorReachable)).toBe(true);
  });

  it('total 恒等于入参岗位总数 jobs.length', () => {
    const jobs = [makeJob({ id: 'A' }), makeJob({ id: 'B' }), makeJob({ id: 'C' })];
    expect(buildJobTableStats(jobs).total).toBe(3);
  });

  it('27 届口径：同时识别种子「2027 届」与远程短写「27届」，排除空串/2028 届/26届', () => {
    const jobs = [
      makeJob({ id: 'A', cohortRequired: '2027 届' }),
      makeJob({ id: 'B', cohortRequired: '27届' }),
      makeJob({ id: 'C', cohortRequired: '2027届' }),
      makeJob({ id: 'D', cohortRequired: '' }),
      makeJob({ id: 'E', cohortRequired: '2028 届' }),
      makeJob({ id: 'F', cohortRequired: '26届' }),
    ];
    expect(buildJobTableStats(jobs).cohort2027).toBe(3);
  });

  it('本科起可投口径：大专/本科计入，硕士/博士不计入，未知学历不臆断计入', () => {
    const jobs = [
      makeJob({ id: 'A', educationRequired: '大专' }),
      makeJob({ id: 'B', educationRequired: '本科' }),
      makeJob({ id: 'C', educationRequired: '硕士' }),
      makeJob({ id: 'D', educationRequired: '博士' }),
    ];
    expect(buildJobTableStats(jobs).bachelorReachable).toBe(2);
    // 学历字段缺失/越界时安全忽略，不抛错也不误计
    const unknown = makeJob({ id: 'E' });
    unknown.educationRequired = undefined;
    expect(buildJobTableStats([unknown]).bachelorReachable).toBe(0);
  });
});

describe('buildJobRow 行视图映射', () => {
  it('种子岗（无 origin 与 seed-origin 两种）：deadline 回落「—」、isRemote=false、外链 null', () => {
    const bare = buildJobRow(makeJob({ id: 'SEED-1' }));
    expect(bare.deadline).toBe('—');
    expect(bare.isRemote).toBe(false);
    expect(bare.applyUrl).toBeNull();
    expect(bare.announcementUrl).toBeNull();
    expect(bare.sourceLabel).toBe('');

    const seeded = buildJobRow(
      makeJob({ id: 'SEED-2', origin: { kind: 'seed', sourceLabel: '虚构校招 JD 种子' } }),
    );
    expect(seeded.deadline).toBe('—');
    expect(seeded.isRemote).toBe(false);
    expect(seeded.sourceLabel).toBe('虚构校招 JD 种子');
  });

  it('远程岗：有值时 deadline/applyUrl/announcementUrl 原样透传；为 null 时外链保留 null、deadline 回落「—」', () => {
    const full = buildJobRow(
      makeJob({
        id: 'REMOTE-1',
        cohortRequired: '27届',
        origin: {
          kind: 'remote',
          sourceLabel: '实习面经看板',
          applyUrl: 'https://example.com/apply/r1',
          announcementUrl: 'https://example.com/notice/r1',
          deadline: '2026/12/31',
        },
      }),
    );
    expect(full.isRemote).toBe(true);
    expect(full.sourceLabel).toBe('实习面经看板');
    expect(full.deadline).toBe('2026/12/31');
    expect(full.applyUrl).toBe('https://example.com/apply/r1');
    expect(full.announcementUrl).toBe('https://example.com/notice/r1');

    const partial = buildJobRow(
      makeJob({
        id: 'REMOTE-2',
        origin: {
          kind: 'remote',
          sourceLabel: '实习面经看板',
          applyUrl: null,
          announcementUrl: null,
          deadline: null,
        },
      }),
    );
    expect(partial.applyUrl).toBeNull();
    expect(partial.announcementUrl).toBeNull();
    expect(partial.deadline).toBe('—');
  });

  it('技能截断：超过 3 个只取前 3，且不修改原 requiredSkills 数组（返回新数组）', () => {
    const job = makeJob({
      id: 'SKILL-1',
      requiredSkills: ['SQL', 'Python', 'Tableau', 'Excel', 'SPSS', 'R'],
    });
    const row = buildJobRow(job);
    expect(row.skillTags).toEqual(['SQL', 'Python', 'Tableau']);
    expect(row.skillTags).toHaveLength(3);
    expect(row.skillTags).not.toBe(job.requiredSkills);
    // 原数组保持 6 个，证明纯函数未污染入参
    expect(job.requiredSkills).toHaveLength(6);
    expect(job.requiredSkills).toEqual(['SQL', 'Python', 'Tableau', 'Excel', 'SPSS', 'R']);
  });

  it('技能不足 3 个原样保留；基础列值 id/company/title/city/cohort/education/recruitType 正确透传', () => {
    const row = buildJobRow(
      makeJob({
        id: 'COL-1',
        company: '麦穗金融',
        title: '数据研发',
        city: '上海',
        requiredSkills: ['SQL', 'Excel', 'R'],
      }),
    );
    expect(row.skillTags).toEqual(['SQL', 'Excel', 'R']);
    expect(row.id).toBe('COL-1');
    expect(row.company).toBe('麦穗金融');
    expect(row.title).toBe('数据研发');
    expect(row.city).toBe('上海');
    expect(row.cohort).toBe('2027 届');
    expect(row.education).toBe('本科');
    expect(row.recruitType).toBe('秋招');
  });
});

describe('S31 resolveDeadlineStatus 截止三态（时钟可注入，按中国当地日历）', () => {
  const chinaTime = (year, monthIndex, day, hour = 0, minute = 0, second = 0) =>
    new Date(Date.UTC(year, monthIndex, day, hour - 8, minute, second));

  it('截止日当天仍 open、前一天 open、截止次日起 closed', () => {
    const deadline = '2026/12/31';
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 31))).toBe('open');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 30))).toBe('open');
    expect(resolveDeadlineStatus(deadline, chinaTime(2027, 0, 1))).toBe('closed');
  });

  it('月份跨界：12/1 截止，11/30 仍 open、当天 open、12/2 起 closed', () => {
    const deadline = '2026/12/1';
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 10, 30))).toBe('open');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 1))).toBe('open');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 2))).toBe('closed');
  });

  it('年份跨界：2026/12/31 截止，2027/1/1 为 closed、2025 年同日为 open', () => {
    const deadline = '2026/12/31';
    expect(resolveDeadlineStatus(deadline, chinaTime(2027, 0, 1))).toBe('closed');
    expect(resolveDeadlineStatus(deadline, chinaTime(2025, 11, 31))).toBe('open');
  });

  it('兼容斜杠与连字符两种写法及补零/不补零，同一截止日判定一致', () => {
    const deadlineDay = chinaTime(2026, 0, 5);
    expect(resolveDeadlineStatus('2026/01/05', deadlineDay)).toBe('open');
    expect(resolveDeadlineStatus('2026-01-05', deadlineDay)).toBe('open');
    expect(resolveDeadlineStatus('2026/1/5', deadlineDay)).toBe('open');
    expect(resolveDeadlineStatus('2026-1-5', deadlineDay)).toBe('open');
    expect(resolveDeadlineStatus('2026-01-05', chinaTime(2026, 0, 6))).toBe('closed');
  });

  it('null/undefined/空串/纯空格/「—」/「招满即止」一律 unknown，绝不臆断 open/closed', () => {
    const now = new Date(2026, 11, 15);
    expect(resolveDeadlineStatus(null, now)).toBe('unknown');
    expect(resolveDeadlineStatus(undefined, now)).toBe('unknown');
    expect(resolveDeadlineStatus('', now)).toBe('unknown');
    expect(resolveDeadlineStatus('   ', now)).toBe('unknown');
    expect(resolveDeadlineStatus('—', now)).toBe('unknown');
    expect(resolveDeadlineStatus('招满即止', now)).toBe('unknown');
  });

  it('夹带其他文字或非法日历日（2026/2/31、2026/13/1、带时分秒）无法解析，回落 unknown', () => {
    const now = new Date(2026, 11, 15);
    expect(resolveDeadlineStatus('截止 2026/12/31', now)).toBe('unknown');
    expect(resolveDeadlineStatus('2026/2/31', now)).toBe('unknown');
    expect(resolveDeadlineStatus('2026/13/1', now)).toBe('unknown');
    expect(resolveDeadlineStatus('2026/12/31 23:59', now)).toBe('unknown');
  });

  it('点号与中文年月日写法可解析；只比当地日历日，时分秒分量不影响结果', () => {
    const deadlineNight = chinaTime(2026, 10, 30, 23, 59, 59);
    expect(resolveDeadlineStatus('2026.11.30', deadlineNight)).toBe('open');
    expect(resolveDeadlineStatus('2026年11月30日', deadlineNight)).toBe('open');
    expect(resolveDeadlineStatus('2026年11月30', deadlineNight)).toBe('open');
    expect(resolveDeadlineStatus('2026.11.30', chinaTime(2026, 11, 1))).toBe('closed');
  });

  it('S31 巡检证据回归：蜀道资本 2026/11/30 截止，12 月任一天均 closed、截止当天 open', () => {
    const deadline = '2026/11/30';
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 10, 30))).toBe('open');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 1))).toBe('closed');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 15))).toBe('closed');
    expect(resolveDeadlineStatus(deadline, chinaTime(2026, 11, 31))).toBe('closed');
  });

  it('同一绝对时间以中国午夜为界，并拒绝混用分隔符或无效时钟', () => {
    const deadline = '2026/11/30';
    const beforeMidnight = new Date('2026-11-30T15:59:59Z');
    const afterMidnight = new Date('2026-11-30T16:00:00Z');
    expect(resolveDeadlineStatus(deadline, beforeMidnight)).toBe('open');
    expect(resolveDeadlineStatus(deadline, afterMidnight)).toBe('closed');
    expect(resolveDeadlineStatus('2026/11-30', afterMidnight)).toBe('unknown');
    expect(resolveDeadlineStatus(deadline, new Date(NaN))).toBe('unknown');
  });
});

describe('S31 buildJobRow.deadlineStatus 行内三态派生', () => {
  it('种子岗无 deadline 回落「—」，deadlineStatus 为 unknown，不臆断状态', () => {
    const row = buildJobRow(makeJob({ id: 'SEED-S31' }));
    expect(row.deadline).toBe('—');
    expect(row.deadlineStatus).toBe('unknown');
  });

  it('远程岗「招满即止」非日期文本：deadline 原样透传且 status=unknown，投递入口不被拦截', () => {
    const row = buildJobRow(
      makeJob({ id: 'REMOTE-UNK-S31', origin: { kind: 'remote', deadline: '招满即止' } }),
    );
    expect(row.deadline).toBe('招满即止');
    expect(row.deadlineStatus).toBe('unknown');
  });

  it('远程岗明确远古日期恒 closed、明确远期日期恒 open（固定日历事实，不随运行时钟翻转）', () => {
    const closed = buildJobRow(
      makeJob({ id: 'REMOTE-CLOSED-S31', origin: { kind: 'remote', deadline: '2000/01/01' } }),
    );
    expect(closed.deadline).toBe('2000/01/01');
    expect(closed.deadlineStatus).toBe('closed');

    const open = buildJobRow(
      makeJob({ id: 'REMOTE-OPEN-S31', origin: { kind: 'remote', deadline: '2099/12/31' } }),
    );
    expect(open.deadline).toBe('2099/12/31');
    expect(open.deadlineStatus).toBe('open');
  });
});

describe('paginateRows 前端纯分页', () => {
  it('PAGE_SIZE 常量固定为 20（对标 ai-job 每页 20 条）', () => {
    expect(PAGE_SIZE).toBe(20);
  });

  it('21 行边界：第 1 页取前 20 条、末页（第 2 页）取剩余 1 条，totalPages=2、total=21', () => {
    const rows = makeRows(21);
    const first = paginateRows(rows, 1, PAGE_SIZE);
    expect(first.items).toHaveLength(20);
    expect(first.items[0].id).toBe('JOB-1');
    expect(first.items[19].id).toBe('JOB-20');
    expect(first.totalPages).toBe(2);
    expect(first.total).toBe(21);

    const last = paginateRows(rows, 2, PAGE_SIZE);
    expect(last.items).toHaveLength(1);
    expect(last.items[0].id).toBe('JOB-21');
    expect(last.page).toBe(2);
  });

  it('恰好 20 行只有 1 页；越界请求第 2 页钳制回第 1 页且返回全部 20 条', () => {
    const rows = makeRows(20);
    const view = paginateRows(rows, 2, PAGE_SIZE);
    expect(view.totalPages).toBe(1);
    expect(view.page).toBe(1);
    expect(view.items).toHaveLength(20);
  });

  it('负数与零页码钳制到第 1 页', () => {
    const rows = makeRows(45);
    expect(paginateRows(rows, -8, PAGE_SIZE).page).toBe(1);
    expect(paginateRows(rows, 0, PAGE_SIZE).page).toBe(1);
  });

  it('NaN 页码钳制到第 1 页，不返回 NaN', () => {
    const view = paginateRows(makeRows(45), Number.NaN, PAGE_SIZE);
    expect(view.page).toBe(1);
    expect(Number.isFinite(view.page)).toBe(true);
  });

  it('Infinity 页码钳制到末页', () => {
    const view = paginateRows(makeRows(45), Number.POSITIVE_INFINITY, PAGE_SIZE);
    expect(view.totalPages).toBe(3);
    expect(view.page).toBe(3);
    expect(view.items).toHaveLength(5);
  });

  it('超大有限页码钳制到末页，不产出空越界页', () => {
    const view = paginateRows(makeRows(45), 999999, PAGE_SIZE);
    expect(view.page).toBe(3);
    expect(view.items).toHaveLength(5);
  });

  it('空数组：安全返回第 1 页空切片，totalPages 兜底为 1，不抛错', () => {
    const view = paginateRows([], 1, PAGE_SIZE);
    expect(view.items).toEqual([]);
    expect(view.page).toBe(1);
    expect(view.totalPages).toBe(1);
    expect(view.total).toBe(0);
  });

  it('非法 pageSize（0/负数/NaN）回退 PAGE_SIZE，仍按 20 条切片', () => {
    const rows = makeRows(25);
    expect(paginateRows(rows, 1, 0).pageSize).toBe(PAGE_SIZE);
    expect(paginateRows(rows, 1, -4).pageSize).toBe(PAGE_SIZE);
    expect(paginateRows(rows, 1, Number.NaN).pageSize).toBe(PAGE_SIZE);
    expect(paginateRows(rows, 1, 0).items).toHaveLength(20);
  });
});
