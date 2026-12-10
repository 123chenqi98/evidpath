// S25 简历解析引擎四缺陷回归测试：纯 node 环境、无 IO 随机、同输入同输出。
// 覆盖：①技能碎片治理 ②学历同义词+标签 high ③目标方向双通道 ④无日期经历兜底，
// 以及匿名合成夹具端到端、legacy【】路径与 JSON 入口零回归、v3 版本号。
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import candidate from '../../../data/candidate.json';
import { PARSER_VERSION } from '../jobParser.js';
import { parseResumeFromJson, parseResumeFromText, RESUME_PARSER_VERSION } from '../resumeParser.js';
import {
  detectExperienceHeading,
  inferExperiences,
  inferSkills,
  isPlausibleSkillToken,
  splitSections,
} from '../resumeSections.js';
import { EDUCATION_SYNONYMS } from '../lexicons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ANON_RESUME = fs.readFileSync(
  path.resolve(__dirname, 'fixtures', 'realistic-anon-resume.txt'),
  'utf-8',
);

describe('S25 ① 技能碎片治理 isPlausibleSkillToken / inferSkills', () => {
  it('合法技能词与结构化专名放行，包裹符号/英文叙述词/纯数字/叙述句片段拒绝', () => {
    for (const token of ['SQL', 'Python', 'Excel', 'Power BI', 'R语言', '可视化']) {
      expect(isPlausibleSkillToken(token)).toBe(true);
    }
    for (const token of ['（', '）', '报表）', 'Text', 'to', 'the', '123', '数据清洗', 'A', '']) {
      expect(isPlausibleSkillToken(token)).toBe(false);
    }
  });

  it('无分隔符叙述句不再裸空白切分直收，只保留 SQL/Python 等词典合法词', () => {
    const text = '专业技能\n负责用 SQL 与 Python 完成数据清洗（Text to 报表）';
    const parsed = parseResumeFromText(text);
    expect(parsed.skills).toEqual(['SQL', 'Python']);
    for (const garbage of ['（', '）', 'Text', 'to', '报表）', '数据清洗', '报表']) {
      expect(parsed.skills).not.toContain(garbage);
    }
  });

  it('显式分隔符分支保留合法原词、仅过滤碎片，不改变 Power BI 一类原词', () => {
    const clean = parseResumeFromText('专业技能\nExcel、Tableau、SQL');
    expect(clean.skills).toEqual(['Excel', 'Tableau', 'SQL']);
    const fragmented = parseResumeFromText('专业技能\nExcel、SQL、（');
    expect(fragmented.skills).toEqual(['Excel', 'SQL']);
    expect(fragmented.skills).not.toContain('（');
  });

  it('纯汉字叙述片段被拒、词典内汉字词（长度 ≤6）放行', () => {
    expect(isPlausibleSkillToken('数据清洗')).toBe(false);
    expect(isPlausibleSkillToken('可视化')).toBe(true);
    expect(isPlausibleSkillToken('机器学习')).toBe(true);
  });

  it('inferSkills 直接调用与 parseResumeFromText 口径一致且确定性深相等', () => {
    const text = '专业技能\n负责用 SQL 与 Python 完成数据清洗（Text to 报表）';
    const sections = splitSections(text);
    expect(inferSkills(text, sections).values).toEqual(['SQL', 'Python']);
    expect(parseResumeFromText(text).skills).toEqual(parseResumeFromText(text).skills);
  });
});

describe('S25 ② 学历同义词归一与标签 high 通道', () => {
  it('六组同义词全部归一到四值枚举，教育章节命中给 high 且证据保留原文', () => {
    const cases = [
      ['学士', '本科'],
      ['大学本科', '本科'],
      ['专科', '大专'],
      ['研究生', '硕士'],
      ['硕士研究生', '硕士'],
      ['博士研究生', '博士'],
    ];
    for (const [synonym, expected] of cases) {
      const parsed = parseResumeFromText(`教育背景\n宁海大学（虚构） ${synonym}`);
      expect(parsed.basic.education).toBe(expected);
      expect(parsed.meta.fields.education.confidence).toBe('high');
      expect(parsed.meta.fields.education.evidence).toBe(synonym);
    }
  });

  it('长 key 优先：博士研究生 不得被短词 研究生 抢先误判为硕士', () => {
    const parsed = parseResumeFromText('教育背景\n某大学 博士研究生学历');
    expect(parsed.basic.education).toBe('博士');
    const keys = Object.keys(EDUCATION_SYNONYMS);
    const lengths = keys.map((key) => key.length);
    expect([...lengths].sort((a, b) => b - a)).toEqual(lengths);
  });

  it('标签精确命中走 high 通道且证据为整行标签', () => {
    const parsed = parseResumeFromText('个人信息\n学历：研究生');
    expect(parsed.basic.education).toBe('硕士');
    expect(parsed.meta.fields.education.confidence).toBe('high');
    expect(parsed.meta.fields.education.evidence).toBe('学历：研究生');
  });

  it('无教育章节时全文命中给 medium，全无学历词给 null + low', () => {
    const full = parseResumeFromText('某段叙述 本科');
    expect(full.basic.education).toBe('本科');
    expect(full.meta.fields.education.confidence).toBe('medium');

    const none = parseResumeFromText('专业技能\nSQL');
    expect(none.basic.education).toBeNull();
    expect(none.meta.fields.education.confidence).toBe('low');
    expect(none.meta.fields.education.evidence).toBeNull();
  });
});

describe('S25 ③ 目标方向空格标签 + 章节 medium 兜底', () => {
  it('空格代冒号的同行标签命中 high，证据为整行', () => {
    const parsed = parseResumeFromText('个人信息\n林一\n求职意向 数据分析');
    expect(parsed.basic.targetDirections).toEqual(['数据分析']);
    expect(parsed.meta.fields.targetDirections.confidence).toBe('high');
    expect(parsed.meta.fields.targetDirections.evidence).toContain('求职意向');
  });

  it('独立成行的求职意向标题走章节兜底，给 medium 且证据为 body 首行', () => {
    const parsed = parseResumeFromText('求职意向\n数据分析、AI 数据分析');
    expect(parsed.basic.targetDirections).toEqual(['数据分析', 'AI 数据分析']);
    expect(parsed.meta.fields.targetDirections.confidence).toBe('medium');
    expect(parsed.meta.fields.targetDirections.evidence).toBe('数据分析、AI 数据分析');
  });

  it('冒号标签既有 high 通道零回归', () => {
    const parsed = parseResumeFromText('求职意向：商业分析、数据运营');
    expect(parsed.basic.targetDirections).toEqual(['商业分析', '数据运营']);
    expect(parsed.meta.fields.targetDirections.confidence).toBe('high');
  });

  it('章节兜底过滤城市词/学历词/纯数字/超长叙述句，全被过滤则空数组 + low，禁止臆测', () => {
    const parsed = parseResumeFromText('求职意向\n北京、本科、123、这是一个特别长的叙述句子超过十二个字');
    expect(parsed.basic.targetDirections).toEqual([]);
    expect(parsed.meta.fields.targetDirections.confidence).toBe('low');
  });

  it('无任何意向线索时返回空数组 + low', () => {
    const parsed = parseResumeFromText('个人信息\n林一\n本科');
    expect(parsed.basic.targetDirections).toEqual([]);
    expect(parsed.meta.fields.targetDirections.confidence).toBe('low');
  });
});

describe('S25 ④ 无日期经历不丢失 detectExperienceHeading / inferExperiences', () => {
  it('detectExperienceHeading 三类抬头判 true，长句/自身 bullet/空行判 false', () => {
    expect(detectExperienceHeading('某项目｜负责人')).toBe(true);
    expect(detectExperienceHeading('某项目 职位：数据分析师')).toBe(true);
    expect(detectExperienceHeading('某数据分析项目', '- 负责搭建看板')).toBe(true);
    expect(detectExperienceHeading('某数据分析项目')).toBe(false);
    expect(detectExperienceHeading('- 负责用 SQL 清洗数据', '- 下一条也是 bullet')).toBe(false);
    expect(detectExperienceHeading('这是一个长度超过三十个字的职责长句子不应该被当成抬头哦哦哦哦哦')).toBe(false);
    expect(detectExperienceHeading('')).toBe(false);
  });

  it('无日期项目章节产出 ≥1 条经历，period 为空串且 metrics/动作词/工具栈正常', () => {
    const text = [
      '项目经历',
      '学业预警数据分析项目（虚构课程项目）｜项目负责人',
      '- 负责用 SQL 与 Python 完成数据清洗',
      '- 模型召回率 0.82，预警复核准确率 78%',
    ].join('\n');
    const parsed = parseResumeFromText(text);
    expect(parsed.experiences).toHaveLength(1);
    const exp = parsed.experiences[0];
    expect(exp.kind).toBe('项目');
    expect(exp.period).toBe('');
    expect(exp.name).toContain('学业预警');
    expect(exp.metrics).toEqual(['模型召回率 0.82，预警复核准确率 78%']);
    expect(exp.actionWords).toEqual(expect.arrayContaining(['负责']));
    expect(exp.toolStack).toEqual(expect.arrayContaining(['SQL', 'Python']));
  });

  it('整章判不出抬头时至少产出 1 条 name 为空、duty 为全文的保底条目，不静默丢内容', () => {
    const parsed = parseResumeFromText('项目经历\n负责日常数据清洗与看板维护，支撑 12 家门店');
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.experiences[0].name).toBe('');
    expect(parsed.experiences[0].metrics).toEqual([
      '负责日常数据清洗与看板维护，支撑 12 家门店',
    ]);
  });

  it('日期主通道零回归：日期行打头不产生多余兜底条目，period 正常抽取', () => {
    const text = [
      '项目经历',
      '2026.03-2026.05 某数据项目（虚构）｜组长',
      '清洗 1.8 万条脱敏记录，输出 12 页报告',
    ].join('\n');
    const parsed = parseResumeFromText(text);
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.experiences[0].period).toBe('2026.03-2026.05');
    expect(parsed.experiences[0].name).toContain('某数据项目');
  });

  it('ParsedExperience 字段形状七键恒定，period 是 string 不是 null', () => {
    const sections = splitSections('项目经历\n某项目｜负责人\n- 负责建模');
    const experiences = inferExperiences(sections);
    expect(experiences[0].period).toBe('');
    expect(typeof experiences[0].period).toBe('string');
    expect(Object.keys(experiences[0]).sort()).toEqual(
      ['actionWords', 'kind', 'metrics', 'name', 'period', 'role', 'toolStack'].sort(),
    );
  });
});

describe('S25 匿名合成夹具端到端（realistic-anon-resume.txt）', () => {
  const parsed = parseResumeFromText(ANON_RESUME);

  it('版本号为 v3，携带 rawText，联系方式识别正确（测试号段 + example.com）', () => {
    expect(parsed.parserVersion).toBe('resume-parser/v3');
    expect(RESUME_PARSER_VERSION).toBe('resume-parser/v3');
    expect(parsed.meta.rawText).toContain('林一');
    expect(parsed.contacts).toEqual({ phone: '13800000000', email: 'linyi@example.com' });
  });

  it('姓名/学历同义词/届别/空格标签目标方向端到端正确', () => {
    expect(parsed.basic.name).toBe('林一');
    expect(parsed.basic.education).toBe('本科');
    expect(parsed.meta.fields.education.evidence).toBe('学士');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.basic.targetDirections).toEqual(['数据分析']);
  });

  it('技能只含合法词，四缺陷碎片零入库', () => {
    expect(parsed.skills).toEqual(expect.arrayContaining(['SQL', 'Python']));
    for (const garbage of ['（', '）', 'Text', 'to', '报表）', '数据清洗']) {
      expect(parsed.skills).not.toContain(garbage);
    }
  });

  it('无日期项目经历完整保留：1 段、period 空串、指标与工具栈有值', () => {
    expect(parsed.experiences).toHaveLength(1);
    const exp = parsed.experiences[0];
    expect(exp.period).toBe('');
    expect(exp.name).toBe('学业预警数据分析项目（虚构课程项目）');
    expect(exp.role).toBe('项目负责人');
    expect(exp.metrics.length).toBeGreaterThan(0);
    expect(exp.toolStack).toEqual(expect.arrayContaining(['SQL', 'Python']));
  });

  it('high/medium 证据均可在 rawText 回溯，且两次解析深度相等', () => {
    for (const field of Object.values(parsed.meta.fields)) {
      if (field.confidence !== 'low') {
        expect(field.evidence).not.toBeNull();
        expect(parsed.meta.rawText).toContain(field.evidence);
      }
    }
    expect(parseResumeFromText(ANON_RESUME)).toEqual(parsed);
  });
});

describe('S25 legacy【】路径与 JSON 入口零回归对照', () => {
  const legacyText = [
    '姓名：李明',
    '学历：本科　　届别：2027 届',
    '技能清单：SQL、Excel',
    '【实习】杭州云帆零售科技（虚构）｜数据分析实习生｜2026.06–2026.09',
    '职责：负责经营日报，用 SQL 重构取数口径',
    '量化指标：',
    '- 取数从 4 小时降至 20 分钟',
  ].join('\n');

  it('legacy 标签技能块不被补扫污染、经历块沿用 S2 精确解析，版本号随引擎升到 v3', () => {
    const parsed = parseResumeFromText(legacyText);
    expect(parsed.parserVersion).toBe('resume-parser/v3');
    expect(parsed.skills).toEqual(['SQL', 'Excel']);
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.experiences[0].metrics).toEqual(['取数从 4 小时降至 20 分钟']);
    expect(parsed.basic.name).toBe('李明');
  });

  it('JSON 入口结构保持 S2 不变：不追加 contacts/meta，parserVersion 仍为 JD 同源版本', () => {
    const parsed = parseResumeFromJson(candidate);
    expect(parsed.parserVersion).toBe(PARSER_VERSION);
    expect(parsed.entry).toBe('json');
    expect(parsed).not.toHaveProperty('contacts');
    expect(parsed).not.toHaveProperty('meta');
    expect(parseResumeFromJson(candidate)).toEqual(parseResumeFromJson(candidate));
  });
});
