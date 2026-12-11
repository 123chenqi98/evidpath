// S24 岗位池表格化视图模型测试：node 环境，无 React 渲染、不触网、不碰存储。
// 沿用 trackingModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  BACK_TO_TOP_THRESHOLD,
  buildActiveFilterChips,
  buildCompareMatrix,
  buildDrawerAnchors,
  buildJobRow,
  buildJobTableStats,
  canCompare,
  COMPARE_MAX,
  COMPARE_MIN,
  normalizeFilterState,
  paginateRows,
  removeFilterChip,
  resolveDeadlineStatus,
  resolveDrawerSections,
  shouldShowBackToTop,
  toggleCompareSelection,
  toggleFavoriteId,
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

// S40 岗位池交互效率：筛选回显 / 多选对比 / 收藏 / 回到顶部 / 抽屉锚点
const EMPTY = { keyword: '', city: '', education: '', direction: '', recruitType: '' };

describe('S40 buildActiveFilterChips 已选条件回显', () => {
  it('全空筛选不产出任何标签', () => {
    expect(buildActiveFilterChips(EMPTY)).toEqual([]);
  });

  it('按关键词/城市/学历/方向/校招类型固定顺序输出，与筛选控件排列一致', () => {
    const chips = buildActiveFilterChips({
      keyword: 'python',
      city: '杭州',
      education: '本科',
      direction: '数据分析',
      recruitType: '秋招',
    });
    expect(chips.map((chip) => chip.key)).toEqual([
      'keyword',
      'city',
      'education',
      'direction',
      'recruitType',
    ]);
    expect(chips.map((chip) => chip.label)).toEqual([
      '关键词',
      '城市',
      '学历',
      '方向',
      '校招类型',
    ]);
    expect(chips[0].value).toBe('python');
  });

  it('仅回显已生效条件；纯空格关键词不产出标签且 value 已去首尾空格', () => {
    const chips = buildActiveFilterChips({ ...EMPTY, keyword: '   ', city: ' 上海 ' });
    expect(chips).toHaveLength(1);
    expect(chips[0]).toEqual({ key: 'city', label: '城市', value: '上海' });
  });

  it('只有关键词时单独产出 1 个标签，其余条件不受影响', () => {
    const chips = buildActiveFilterChips({ ...EMPTY, keyword: 'SQL' });
    expect(chips).toEqual([{ key: 'keyword', label: '关键词', value: 'SQL' }]);
  });
});

describe('S40 removeFilterChip 单个条件移除', () => {
  it('只清空目标条件，其余条件原样保留', () => {
    const filter = { keyword: 'SQL', city: '杭州', education: '本科', direction: '风控', recruitType: '秋招' };
    const next = removeFilterChip(filter, 'city');
    expect(next).toEqual({ ...filter, city: '' });
    // 入参不被修改
    expect(filter.city).toBe('杭州');
    expect(next).not.toBe(filter);
  });

  it('移除最后一个条件后回到全空筛选状态', () => {
    const next = removeFilterChip({ ...EMPTY, direction: '风控' }, 'direction');
    expect(next).toEqual(EMPTY);
    expect(buildActiveFilterChips(next)).toEqual([]);
  });
});

describe('S40 normalizeFilterState 会话恢复容错', () => {
  it('合法对象原样收敛五项字符串', () => {
    const filter = { keyword: 'SQL', city: '上海', education: '硕士', direction: '数据', recruitType: '春招' };
    expect(normalizeFilterState(filter)).toEqual(filter);
  });

  it('null / undefined / 数组 / 字符串一律回落全空，不抛错', () => {
    expect(normalizeFilterState(null)).toEqual(EMPTY);
    expect(normalizeFilterState(undefined)).toEqual(EMPTY);
    expect(normalizeFilterState(['SQL'])).toEqual(EMPTY);
    expect(normalizeFilterState('SQL')).toEqual(EMPTY);
  });

  it('字段类型不符回落空串，多余键被丢弃', () => {
    const restored = normalizeFilterState({ keyword: 123, city: '杭州', extra: 'x' });
    expect(restored).toEqual({ ...EMPTY, city: '杭州' });
    expect(Object.keys(restored).sort()).toEqual(
      ['city', 'direction', 'education', 'keyword', 'recruitType'].sort(),
    );
  });
});

describe('S40 多选对比选择与门禁', () => {
  it('对比口径与 S18 对齐：最少 2 个、最多 5 个', () => {
    expect(COMPARE_MIN).toBe(2);
    expect(COMPARE_MAX).toBe(5);
  });

  it('未选则加入、已选则移出，返回新数组且不修改入参', () => {
    const start = ['A'];
    const added = toggleCompareSelection(start, 'B');
    expect(added).toEqual(['A', 'B']);
    expect(start).toEqual(['A']);

    const removed = toggleCompareSelection(added, 'A');
    expect(removed).toEqual(['B']);
    expect(added).toEqual(['A', 'B']);
  });

  it('达到上限后拒绝新增，已选中的仍可移出', () => {
    const full = ['A', 'B', 'C', 'D', 'E'];
    expect(toggleCompareSelection(full, 'F')).toEqual(full);
    expect(toggleCompareSelection(full, 'C')).toEqual(['A', 'B', 'D', 'E']);
  });

  it('空 id 与非字符串 id 不改变选择集', () => {
    expect(toggleCompareSelection(['A'], '')).toEqual(['A']);
    expect(toggleCompareSelection(['A'], null)).toEqual(['A']);
  });

  it('canCompare：0/1 个不可发起，2–5 个可发起，超过 5 个不可发起', () => {
    expect(canCompare([])).toBe(false);
    expect(canCompare(['A'])).toBe(false);
    expect(canCompare(['A', 'B'])).toBe(true);
    expect(canCompare(['A', 'B', 'C', 'D', 'E'])).toBe(true);
    expect(canCompare(['A', 'B', 'C', 'D', 'E', 'F'])).toBe(false);
  });
});

describe('S40 收藏与会话内状态', () => {
  it('收藏开关返回新数组，重复点击可取消收藏', () => {
    const empty = [];
    const favorited = toggleFavoriteId(empty, 'JOB-1');
    expect(favorited).toEqual(['JOB-1']);
    expect(empty).toEqual([]);
    expect(toggleFavoriteId(favorited, 'JOB-1')).toEqual([]);
  });

  it('多岗位收藏保持加入顺序，空 id 不写入', () => {
    const list = toggleFavoriteId(toggleFavoriteId([], 'JOB-2'), 'JOB-1');
    expect(list).toEqual(['JOB-2', 'JOB-1']);
    expect(toggleFavoriteId(list, '')).toEqual(list);
  });
});

describe('S40 shouldShowBackToTop 长列表阈值', () => {
  it('阈值固定为 10 行：10 行不出现，11 行起出现', () => {
    expect(BACK_TO_TOP_THRESHOLD).toBe(10);
    expect(shouldShowBackToTop(10)).toBe(false);
    expect(shouldShowBackToTop(11)).toBe(true);
    expect(shouldShowBackToTop(PAGE_SIZE)).toBe(true);
  });

  it('空列表与非法行数不出现控件', () => {
    expect(shouldShowBackToTop(0)).toBe(false);
    expect(shouldShowBackToTop(Number.NaN)).toBe(false);
    expect(shouldShowBackToTop(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('S40 buildCompareMatrix 已选岗位并排对照', () => {
  it('空入参返回空数组，不抛错', () => {
    expect(buildCompareMatrix([])).toEqual([]);
  });

  it('字段顺序固定，values 与传入行顺序严格对齐', () => {
    const rows = [
      buildJobRow(makeJob({ id: 'JOB-A', company: '甲科技', title: '数据研发', city: '杭州' })),
      buildJobRow(makeJob({ id: 'JOB-B', company: '乙金融', title: '风控建模', city: '上海' })),
    ];
    const matrix = buildCompareMatrix(rows);
    expect(matrix.map((field) => field.label)).toEqual([
      '公司',
      '招聘岗位',
      '地点',
      '届别',
      '学历',
      '校招类型',
      '网申截止',
      '必备技能',
    ]);
    const company = matrix.find((field) => field.label === '公司');
    expect(company.values).toEqual(['甲科技', '乙金融']);
    expect(company.values[0]).toBe(rows[0].company);
    expect(company.values[1]).toBe(rows[1].company);
  });

  it('缺失字段回落「—」，已截止岗位在截止列标注（已截止），未截止不标注', () => {
    const blank = makeJob({ id: 'JOB-BLANK', city: '', requiredSkills: [] });
    const closed = makeJob({
      id: 'JOB-CLOSED',
      origin: { kind: 'remote', deadline: '2000/01/01' },
    });
    const matrix = buildCompareMatrix([buildJobRow(blank), buildJobRow(closed)]);
    const city = matrix.find((field) => field.label === '地点');
    expect(city.values[0]).toBe('—');
    const skills = matrix.find((field) => field.label === '必备技能');
    expect(skills.values[0]).toBe('—');
    const deadline = matrix.find((field) => field.label === '网申截止');
    expect(deadline.values[0]).toBe('—');
    expect(deadline.values[1]).toBe('2000/01/01（已截止）');
  });
});

describe('S40 buildDrawerAnchors 抽屉分区锚点', () => {
  it('种子岗解析就绪且有风险线索：含风险/匹配/简历/面试/原文/结构化六项，顺序稳定', () => {
    const anchors = buildDrawerAnchors({ isRemote: false, hasProfile: true, hasRiskClues: true });
    expect(anchors.map((anchor) => anchor.key)).toEqual([
      'risk',
      'match',
      'plan',
      'interview',
      'jd',
      'parsed',
    ]);
    expect(anchors[0].label).toBe('风险线索');
  });

  it('种子岗无风险线索：不产出点了会落空的风险锚点', () => {
    const anchors = buildDrawerAnchors({ isRemote: false, hasProfile: true, hasRiskClues: false });
    expect(anchors.map((anchor) => anchor.key)).toEqual([
      'match',
      'plan',
      'interview',
      'jd',
      'parsed',
    ]);
  });

  it('种子岗解析未就绪：不产出依赖 profile 的锚点', () => {
    expect(buildDrawerAnchors({ isRemote: false, hasProfile: false, hasRiskClues: false })).toEqual([]);
  });

  it('远程岗解析未就绪仍有官方投递与 JD 原文两项锚点', () => {
    const anchors = buildDrawerAnchors({ isRemote: true, hasProfile: false, hasRiskClues: false });
    expect(anchors.map((anchor) => anchor.key)).toEqual(['apply', 'jd']);
  });

  it('远程岗解析就绪：锚点按正文真实顺序「官方投递 → JD 原文 → 风险线索 → 结构化解析」，且不出现种子岗专属分区', () => {
    const anchors = buildDrawerAnchors({ isRemote: true, hasProfile: true, hasRiskClues: false });
    expect(anchors.map((anchor) => anchor.key)).toEqual(['apply', 'jd', 'risk', 'parsed']);
    expect(anchors.map((anchor) => anchor.label)).toEqual([
      '官方投递',
      'JD 原文',
      '风险线索',
      '结构化解析',
    ]);
    expect(anchors.some((anchor) => anchor.key === 'match')).toBe(false);
  });
});

describe('S45 锚点顺序 === 区块顺序（同一份区块定义派生）', () => {
  /** 三个布尔输入的 8 种组合：覆盖种子/远程 × 解析就绪/未就绪 × 有无风险线索 */
  const CASES = [false, true].flatMap((isRemote) =>
    [false, true].flatMap((hasProfile) =>
      [false, true].map((hasRiskClues) => ({ isRemote, hasProfile, hasRiskClues })),
    ),
  );

  it('远程岗区块顺序：官方投递 → JD 原文 → 风险线索 → 结构化解析（JD 原文紧跟投递区，先于风险线索）', () => {
    expect(
      resolveDrawerSections({ isRemote: true, hasProfile: true, hasRiskClues: true }).map(
        (section) => section.key,
      ),
    ).toEqual(['apply', 'jd', 'risk', 'parsed']);
    expect(
      resolveDrawerSections({ isRemote: true, hasProfile: true, hasRiskClues: false }).map(
        (section) => section.key,
      ),
    ).toEqual(['apply', 'jd', 'risk', 'parsed']);
  });

  it('种子岗区块顺序：风险线索 → 匹配分析 → 简历方案 → 面试题单 → JD 原文 → 结构化解析', () => {
    expect(
      resolveDrawerSections({ isRemote: false, hasProfile: true, hasRiskClues: true }).map(
        (section) => section.key,
      ),
    ).toEqual(['risk', 'match', 'plan', 'interview', 'jd', 'parsed']);
    // 无风险线索时不产出风险区块，其余顺序保持不变
    expect(
      resolveDrawerSections({ isRemote: false, hasProfile: true, hasRiskClues: false }).map(
        (section) => section.key,
      ),
    ).toEqual(['match', 'plan', 'interview', 'jd', 'parsed']);
  });

  it('解析未就绪：种子岗零区块，远程岗只有官方投递与 JD 原文', () => {
    expect(resolveDrawerSections({ isRemote: false, hasProfile: false, hasRiskClues: false })).toEqual(
      [],
    );
    expect(
      resolveDrawerSections({ isRemote: true, hasProfile: false, hasRiskClues: true }).map(
        (section) => section.key,
      ),
    ).toEqual(['apply', 'jd']);
  });

  it('不变量：8 种输入下锚点与区块逐项完全一致（key 与文案都不允许分叉）', () => {
    for (const input of CASES) {
      const sections = resolveDrawerSections(input);
      const anchors = buildDrawerAnchors(input);
      expect(anchors).toEqual(sections);
      expect(anchors.map((anchor) => anchor.key)).toEqual(sections.map((section) => section.key));
      expect(anchors.map((anchor) => anchor.label)).toEqual(
        sections.map((section) => section.label),
      );
    }
  });

  it('非法/缺省入参不抛错：按种子岗空态处理，不臆造区块', () => {
    expect(resolveDrawerSections(undefined)).toEqual([]);
    expect(resolveDrawerSections(null)).toEqual([]);
    expect(buildDrawerAnchors(undefined)).toEqual([]);
  });
});
