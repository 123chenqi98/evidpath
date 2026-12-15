import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import candidate from '../../../data/candidate.json';
import { PARSER_VERSION } from '../jobParser.js';
import { parseResumeFromJson, parseResumeFromText, RESUME_PARSER_VERSION } from '../resumeParser.js';
import { extractContacts, splitSections } from '../resumeSections.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readFixture = (name) =>
  fs.readFileSync(path.resolve(__dirname, 'fixtures', name), 'utf-8');

const ZHANGSAN = readFixture('zhangsan-standard.txt');
const LISI = readFixture('lisi-compact.txt');

// 遍历 meta.fields，断言 high/medium 字段证据都能在 rawText 中回溯
function expectEvidenceTraceable(parsed) {
  const fields = parsed.meta.fields;
  for (const field of Object.values(fields)) {
    if (field.confidence === 'high' || field.confidence === 'medium') {
      expect(field.evidence).not.toBeNull();
      expect(parsed.meta.rawText).toContain(field.evidence);
    }
  }
}

describe('S14 真实版式 · 标准分段式夹具（张三）', () => {
  const parsed = parseResumeFromText(ZHANGSAN);

  it('姓名/手机/邮箱/学历/届别/目标方向/城市解析正确', () => {
    expect(parsed.basic.name).toBe('张三');
    expect(parsed.contacts).toEqual({ phone: '13812345678', email: 'zhangsan@example.com' });
    expect(parsed.basic.education).toBe('本科');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.basic.targetDirections).toEqual(['数据分析', 'AI 数据分析']);
    expect(parsed.basic.preferredCities).toEqual(['北京', '杭州']);
  });

  it('毕业时间推导出届别且证据为毕业时间原文', () => {
    expect(parsed.meta.fields.cohort.confidence).toBe('medium');
    expect(parsed.meta.fields.cohort.evidence).toBe('毕业时间：2027.06');
  });

  it('技能保留章节原文技能名（含词典外的 Power BI / R语言），数量不少于明示技能', () => {
    const explicit = ['Power BI', 'R语言', 'SQL', 'Python', 'Tableau', 'FineBI'];
    for (const skill of explicit) {
      expect(parsed.skills).toContain(skill);
    }
    expect(parsed.skills.length).toBeGreaterThanOrEqual(explicit.length);
  });

  it('经历段数与 kind/period/metrics 有值', () => {
    expect(parsed.experiences).toHaveLength(3);
    const kinds = parsed.experiences.map((exp) => exp.kind);
    expect(kinds).toEqual(['实习', '实习', '项目']);
    const first = parsed.experiences[0];
    expect(first.name).toContain('北京星河数据科技有限公司');
    expect(first.role).toBe('数据分析实习生');
    expect(first.period).toBe('2026.06-2026.09');
    expect(first.metrics.length).toBeGreaterThan(0);
    for (const exp of parsed.experiences) {
      expect(exp.period).not.toBe('');
      expect(exp.metrics.length).toBeGreaterThan(0);
      // ParsedExperience 形状保持 S2 不变
      expect(Object.keys(exp).sort()).toEqual(
        ['actionWords', 'kind', 'metrics', 'name', 'period', 'role', 'toolStack'].sort(),
      );
    }
  });

  it('high/medium 字段证据均可在 rawText 中命中', () => {
    expectEvidenceTraceable(parsed);
    expect(parsed.meta.rawText).toContain('张三');
  });
});

describe('S14 真实版式 · 紧凑单行式夹具（李四）', () => {
  const parsed = parseResumeFromText(LISI);

  it('联系方式同行仍能识别姓名与联系方式', () => {
    expect(parsed.basic.name).toBe('李四');
    expect(parsed.contacts).toEqual({ phone: '13987654321', email: 'lisi@example.com' });
  });

  it('学历/显式届别/目标方向/城市（标签+词典合并）正确', () => {
    expect(parsed.basic.education).toBe('硕士');
    expect(parsed.basic.cohort).toBe('2026 届');
    expect(parsed.meta.fields.cohort.confidence).toBe('high');
    expect(parsed.basic.targetDirections).toEqual(['商业分析', '数据运营']);
    expect(parsed.basic.preferredCities.slice(0, 2)).toEqual(['深圳', '广州']);
    expect(parsed.basic.preferredCities).toContain('上海');
  });

  it('紧凑技能章节原文技能名保留，经历 2 段且指标有值', () => {
    for (const skill of ['Excel', 'SQL', 'Python', '数据可视化']) {
      expect(parsed.skills).toContain(skill);
    }
    expect(parsed.experiences).toHaveLength(2);
    expect(parsed.experiences.map((exp) => exp.kind)).toEqual(['实习', '项目']);
    for (const exp of parsed.experiences) {
      expect(exp.period).not.toBe('');
      expect(exp.metrics.length).toBeGreaterThan(0);
    }
  });

  it('证据链可回溯且确定性深相等', () => {
    expectEvidenceTraceable(parsed);
    expect(parseResumeFromText(LISI)).toEqual(parsed);
  });
});

describe('S14 证据/置信度与零伪造兜底', () => {
  it('未识别字段一律 null/空数组 + low，证据为 null', () => {
    const parsed = parseResumeFromText('');
    expect(parsed.basic.name).toBeNull();
    expect(parsed.basic.education).toBeNull();
    expect(parsed.basic.cohort).toBeNull();
    expect(parsed.basic.targetDirections).toEqual([]);
    expect(parsed.basic.preferredCities).toEqual([]);
    expect(parsed.skills).toEqual([]);
    expect(parsed.experiences).toEqual([]);
    expect(parsed.contacts).toEqual({ phone: null, email: null });
    for (const field of Object.values(parsed.meta.fields)) {
      expect(field.confidence).toBe('low');
      expect(field.evidence).toBeNull();
    }
  });

  it('仅章节标题的稀疏输入不抛错且经历为空', () => {
    const parsed = parseResumeFromText('专业技能\n实习经历');
    expect(parsed.experiences).toEqual([]);
    expect(parsed.basic.name).toBeNull();
  });

  it('无联系方式输入不抛错，姓名走启发式、学历走全文命中', () => {
    const parsed = parseResumeFromText('个人信息\n王五\n本科');
    expect(parsed.contacts).toEqual({ phone: null, email: null });
    expect(parsed.basic.name).toBe('王五');
    expect(parsed.basic.education).toBe('本科');
  });

  it('同一文本连续两次解析深度相等（确定性）', () => {
    expect(parseResumeFromText(ZHANGSAN)).toEqual(parseResumeFromText(ZHANGSAN));
  });
});

describe('S14 届别推导模式', () => {
  it('毕业时间 2027.06 推导为 2027 届', () => {
    const parsed = parseResumeFromText('毕业时间 2027.06');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.meta.fields.cohort.evidence).toContain('2027.06');
  });

  it('毕业时间 2027 年 6 月推导为 2027 届', () => {
    const parsed = parseResumeFromText('毕业时间：2027 年 6 月');
    expect(parsed.basic.cohort).toBe('2027 届');
  });

  it('旧版显式 2027 届文本保持原行为', () => {
    const parsed = parseResumeFromText('届别：2027 届');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.meta.fields.cohort.confidence).toBe('high');
  });

  it('S55 教育章节学制区间 2023.09-2027.06 取结束年份推导为 2027 届，证据为整个区间', () => {
    const parsed = parseResumeFromText('教育背景\n宁海大学 学士 2023.09-2027.06');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.meta.fields.cohort.confidence).toBe('medium');
    expect(parsed.meta.fields.cohort.evidence).toBe('2023.09-2027.06');
  });

  it('教育章节只写单个日期时沿用原口径，取该日期的年份', () => {
    const parsed = parseResumeFromText('教育背景\n宁海大学 学士 2027.06');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.meta.fields.cohort.evidence).toBe('2027.06');
  });

  it('S55 学制区间以「至今」结尾表示在读：不拿入学年份冒充毕业届别', () => {
    const parsed = parseResumeFromText('教育背景\n宁海大学 硕士 2025.09-至今');
    expect(parsed.basic.cohort).toBeNull();
    expect(parsed.meta.fields.cohort.confidence).toBe('low');
  });
});

describe('S14 人造标签版式零回归（分层隔离）', () => {
  const labelText = [
    '姓名：李明',
    '学历：本科　　届别：2027 届',
    '目标方向：数据分析、AI 数据分析',
    '偏好城市：杭州、上海、深圳',
    '技能清单：SQL、Excel',
    '【实习】杭州云帆零售科技（虚构）｜数据分析实习生｜2026.06–2026.09',
    '职责：负责经营日报，用 SQL 重构取数口径并搭建看板',
    '量化指标：',
    '- 取数从 4 小时降至 20 分钟',
    '- 看板覆盖 120 家门店',
  ].join('\n');

  it('标签技能块不被全文词典补扫污染', () => {
    const parsed = parseResumeFromText(labelText);
    // 职责正文含「口径」，但技能只取标签块，不得混入「指标口径治理」
    expect(parsed.skills).toEqual(['SQL', 'Excel']);
  });

  it('标签经历块沿用 S2 精确解析', () => {
    const parsed = parseResumeFromText(labelText);
    expect(parsed.experiences).toHaveLength(1);
    expect(parsed.experiences[0].metrics).toEqual([
      '取数从 4 小时降至 20 分钟',
      '看板覆盖 120 家门店',
    ]);
    expect(parsed.basic.name).toBe('李明');
    expect(parsed.basic.preferredCities).toEqual(['杭州', '上海', '深圳']);
  });

  it('PDF 入口携带独立简历版本号与 meta.rawText', () => {
    const parsed = parseResumeFromText(labelText);
    expect(parsed.parserVersion).toBe(RESUME_PARSER_VERSION);
    expect(parsed.meta.rawText).toContain('姓名：李明');
    expect(parsed.contacts).toEqual({ phone: null, email: null });
  });

  it('JSON 入口结构与版本号保持 S2 不变（不追加 contacts/meta）', () => {
    const parsed = parseResumeFromJson(candidate);
    expect(parsed.parserVersion).toBe(PARSER_VERSION);
    expect(parsed.entry).toBe('json');
    expect(parsed).not.toHaveProperty('contacts');
    expect(parsed).not.toHaveProperty('meta');
    expect(parseResumeFromJson(candidate)).toEqual(parseResumeFromJson(candidate));
  });
});

describe('S14 纯函数模块可在 node 直接单测', () => {
  it('splitSections 空输入回退全文单段且不抛错', () => {
    const sections = splitSections('');
    expect(sections).toEqual([{ sectionKey: 'full', title: null, body: '' }]);
  });

  it('extractContacts 先于章节逻辑全文提取', () => {
    expect(extractContacts(' reach me at 13812345678 / zhangsan@example.com ')).toEqual({
      phone: '13812345678',
      email: 'zhangsan@example.com',
    });
  });
});
