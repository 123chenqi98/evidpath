// S25 解析覆盖度纯逻辑测试：node 环境、无 React 渲染、不触网不碰 storage；
// 沿用 resumeGapModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import { buildResumeCoverage } from '../resumeInsights';

// 构造一份全字段识别的 PDF 入口 ParsedResume（含 contacts/meta），各用例按需覆盖。
function makeParsed(overrides = {}) {
  return {
    parserVersion: 'resume-parser/v3',
    entry: 'pdf',
    basic: {
      name: '林一',
      education: '本科',
      cohort: '2027 届',
      targetDirections: ['数据分析'],
      preferredCities: ['杭州'],
    },
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '项目',
        name: '某项目',
        role: '负责人',
        period: '',
        actionWords: ['负责'],
        metrics: ['召回率 0.82'],
        toolStack: ['SQL'],
      },
    ],
    contacts: { phone: '13800000000', email: 'linyi@example.com' },
    meta: {
      rawText: '林一\n求职意向 数据分析',
      fields: {
        name: { confidence: 'medium', evidence: '林一' },
        education: { confidence: 'high', evidence: '学士' },
        cohort: { confidence: 'medium', evidence: '毕业时间：2027.06' },
        targetDirections: { confidence: 'high', evidence: '求职意向 数据分析' },
        preferredCities: { confidence: 'medium', evidence: '杭州' },
        skills: { confidence: 'high', evidence: 'SQL、Python' },
      },
    },
    ...overrides,
  };
}

describe('buildResumeCoverage 覆盖度推导', () => {
  it('全识别：六字段 recognized、coveragePercent=100、无缺失标签、联系方式齐备', () => {
    const coverage = buildResumeCoverage(makeParsed());

    expect(coverage.totalCount).toBe(6);
    expect(coverage.recognizedCount).toBe(6);
    expect(coverage.coveragePercent).toBe(100);
    expect(coverage.missingLabels).toEqual([]);
    expect(coverage.fields.every((field) => field.recognized)).toBe(true);
    expect(coverage.contactReady).toBe(true);
    expect(coverage.experienceCount).toBe(1);
    expect(coverage.skillCount).toBe(2);
  });

  it('部分缺失：仅姓名+技能识别时 recognizedCount=2、百分比 33、缺失标签含其余四项', () => {
    const coverage = buildResumeCoverage(
      makeParsed({
        basic: {
          name: '林一',
          education: null,
          cohort: null,
          targetDirections: [],
          preferredCities: [],
        },
        skills: ['SQL'],
        contacts: { phone: '13800000000', email: null },
      }),
    );

    expect(coverage.recognizedCount).toBe(2);
    expect(coverage.coveragePercent).toBe(33);
    expect(coverage.missingLabels).toEqual(['学历', '届别', '目标方向', '偏好城市']);
    expect(coverage.fields.find((field) => field.key === 'name').recognized).toBe(true);
    expect(coverage.fields.find((field) => field.key === 'skills').recognized).toBe(true);
    // 仅手机、无邮箱：联系方式不齐备
    expect(coverage.contactReady).toBe(false);
    expect(coverage.skillCount).toBe(1);
  });

  it('全空：recognizedCount=0、coveragePercent=0、六标签全部缺失、contactReady=false', () => {
    const coverage = buildResumeCoverage(
      makeParsed({
        basic: {
          name: null,
          education: null,
          cohort: null,
          targetDirections: [],
          preferredCities: [],
        },
        skills: [],
        experiences: [],
        contacts: { phone: null, email: null },
      }),
    );

    expect(coverage.recognizedCount).toBe(0);
    expect(coverage.coveragePercent).toBe(0);
    expect(coverage.missingLabels).toEqual(['姓名', '学历', '届别', '目标方向', '偏好城市', '技能']);
    expect(coverage.experienceCount).toBe(0);
    expect(coverage.skillCount).toBe(0);
    expect(coverage.contactReady).toBe(false);
  });

  it('无 contacts（JSON 入口形态）：不抛错、contactReady=false，识别计数仍按 basic/skills 计算', () => {
    const parsed = makeParsed();
    delete parsed.contacts;
    const coverage = buildResumeCoverage(parsed);

    expect(coverage.contactReady).toBe(false);
    expect(coverage.recognizedCount).toBe(6);
    expect(coverage.coveragePercent).toBe(100);
  });

  it('证据原样透传不改写；无 meta 时 confidence 兜底 low、evidence 兜底 null', () => {
    const withMeta = buildResumeCoverage(makeParsed());
    const educationField = withMeta.fields.find((field) => field.key === 'education');
    expect(educationField.confidence).toBe('high');
    expect(educationField.evidence).toBe('学士');

    const noMeta = buildResumeCoverage(makeParsed({ meta: undefined }));
    for (const field of noMeta.fields) {
      expect(field.confidence).toBe('low');
      expect(field.evidence).toBeNull();
    }
  });

  it('确定性：同输入两次调用深相等，且不修改入参', () => {
    const parsed = makeParsed();
    const snapshot = JSON.stringify(parsed);

    const first = buildResumeCoverage(parsed);
    const second = buildResumeCoverage(parsed);

    expect(second).toEqual(first);
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});
