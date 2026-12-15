// S55 简历岗位推荐引擎测试：纯 node 环境、零 IO 随机、同输入同输出。
// 覆盖：学历补全与拒绝口径、硬门槛通过者排前、推荐语只来自规则事实、名次确定性、简历原文引用。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import candidateSeed from '../../../data/candidate.json';
import jobsSeed from '../../../data/jobs.json';
import { parseResumeFromText } from '../../parsers/resumeParser.js';
import {
  RECOMMEND_ENGINE_VERSION,
  buildRecommendation,
  resolveRecommendCandidate,
} from '../recommendEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ANON_RESUME = fs.readFileSync(
  path.resolve(__dirname, '../../parsers/__tests__/fixtures/realistic-anon-resume.txt'),
  'utf-8',
);

// 本科 · 2027 届 · 杭州 · SQL/Excel/Python：与 JOB-001（数据分析校招生）口径最接近
const UNDERGRAD_RESUME = [
  '个人信息',
  '林一',
  '求职意向 数据分析',
  '意向城市 杭州',
  '教育背景',
  '宁海大学 学士 2023.09-2027.06',
  '毕业时间：2027.06',
  '实习经历',
  '云帆零售 数据分析实习生 2026.03-2026.06',
  '负责经营日报，用 SQL 重构取数口径，取数从 4 小时降至 20 分钟',
  '搭建 Excel 看板 12 张，覆盖门店 300 家',
  '项目经历',
  '学业预警数据分析项目｜项目负责人',
  '- 负责用 SQL 与 Python 完成数据清洗，模型召回率 0.82',
].join('\n');

function build(text = UNDERGRAD_RESUME, education) {
  const parsed = parseResumeFromText(text);
  const candidate = resolveRecommendCandidate({ seed: candidateSeed, parsed, education });
  return buildRecommendation({ candidate, parsedResume: parsed, resumeText: text, jobs: jobsSeed });
}

describe('S55 resolveRecommendCandidate 学历补全', () => {
  it('简历未识别学历且未显式选择 → invalid_request_body，不臆测学历', () => {
    const parsed = parseResumeFromText('项目经历\n某项目 2026.01-2026.02\n负责报表');
    expect(() => resolveRecommendCandidate({ seed: candidateSeed, parsed })).toThrowError(
      expect.objectContaining({ code: 'invalid_request_body' }),
    );
  });

  it('显式学历合法时补齐草稿；非法 → invalid_education', () => {
    const parsed = parseResumeFromText('项目经历\n某项目 2026.01-2026.02\n负责报表');
    const candidate = resolveRecommendCandidate({ seed: candidateSeed, parsed, education: ' 本科 ' });
    expect(candidate.education).toBe('本科');
    expect(candidate.id).toBe(candidateSeed.id);
    expect(() => resolveRecommendCandidate({ seed: candidateSeed, parsed, education: '研究生' })).toThrowError(
      expect.objectContaining({ code: 'invalid_education' }),
    );
  });
});

describe('S55 buildRecommendation 排序与口径', () => {
  it('版本号固定；对全部种子岗产出推荐，硬门槛通过者排在未通过者之前', () => {
    const result = build();
    expect(result.engineVersion).toBe(RECOMMEND_ENGINE_VERSION);
    expect(result.jobCount).toBe(jobsSeed.length);
    expect(result.items).toHaveLength(jobsSeed.length);
    expect(result.items.map((item) => item.rank)).toEqual([1, 2, 3, 4, 5]);

    const passed = result.items.filter((item) => item.hardGatePassed);
    const failed = result.items.filter((item) => !item.hardGatePassed);
    expect(passed.length).toBe(result.passedCount);
    expect(result.passedCount).toBe(3); // 本科可投 JOB-001/003/005；JOB-002/004 要求硕士
    expect(result.items.slice(0, passed.length)).toEqual(passed);
    expect(result.items.slice(passed.length)).toEqual(failed);
    for (const item of failed) expect(item.tier).toBe('不建议');
  });

  it('硬门槛通过组内按总分降序，本科 + 数据分析技能背景下数据分析岗居首', () => {
    const { items } = build();
    expect(items[0].jobId).toBe('JOB-001');
    expect(items[0].hardGatePassed).toBe(true);
    expect(items[0].totalScore).toBeGreaterThanOrEqual(items[1].totalScore);
    expect(items[0].checks.map((check) => check.passed)).toEqual([true, true, true]);
  });

  it('推荐语只来自规则事实：技能覆盖、JD 命中与缺口逐项可核对', () => {
    const top = build().items[0];
    expect(top.skills.matchedRequired).toEqual(expect.arrayContaining(['SQL', 'Excel', 'Python']));
    expect(top.skills.missingRequired).toEqual(expect.arrayContaining(['pandas', 'FineBI']));
    expect(top.skills.missingRequired).not.toContain('SQL');
    expect(top.highlights).toContain(
      `必备技能覆盖 ${top.skills.matchedRequired.length}/${top.skills.matchedRequired.length + top.skills.missingRequired.length}`,
    );
    expect(top.highlights.some((line) => line.startsWith('硬门槛全部满足'))).toBe(true);
    expect(top.gaps.some((line) => line.startsWith('必备技能未覆盖'))).toBe(true);
    expect(top.experience.termCount).toBeGreaterThan(0);
    expect(top.experience.hitCount).toBeGreaterThanOrEqual(top.experience.matchedTerms.length);
    expect(top.highlights.some((line) => line.startsWith('JD 关键词在简历中命中'))).toBe(true);
  });

  it('硕士岗位对本科生判定硬门槛未通过，并在缺口里逐条说明原因', () => {
    const masterJob = build().items.find((item) => item.jobId === 'JOB-002');
    expect(masterJob.hardGatePassed).toBe(false);
    expect(masterJob.checks.find((check) => check.key === 'education')).toMatchObject({
      passed: false,
      detail: '岗位要求硕士 · 简历本科',
    });
    expect(masterJob.gaps).toContain('学历不满足：岗位要求硕士 · 简历本科');
  });

  it('JD 命中词附简历原文引用，引用可在简历正文中回溯', () => {
    const sqlHit = build().items[0].experience.matchedTerms.find((term) => term.term === 'SQL');
    expect(sqlHit.kind).toBe('skill');
    expect(sqlHit.quote).toContain('SQL');
    expect(UNDERGRAD_RESUME).toContain(sqlHit.quote.replace(/^…|…$/g, ''));
  });

  it('同输入两次调用深度相等，不修改入参', () => {
    const first = build();
    expect(build()).toEqual(first);
    expect(jobsSeed[0].id).toBe('JOB-001');
  });

  it('匿名合成简历（无显式学历标签但有「学士」）也能生成推荐', () => {
    const result = build(ANON_RESUME);
    expect(result.candidate.education).toBe('本科');
    expect(result.candidate.name).toBe('林一');
    expect(result.items[0].hardGatePassed).toBe(true); // 城市缺口只扣分，不构成硬伤
    expect(result.items[0].checks.find((check) => check.key === 'city').passed).toBe(false);
    expect(result.items[0].checks.find((check) => check.key === 'cohort').passed).toBe(true);
  });
});
