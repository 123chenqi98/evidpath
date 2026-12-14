import { describe, expect, it } from 'vitest';
import { joinPdfTextItems } from '../pdfExtract.js';
import { parseResumeFromText } from '../resumeParser.js';

describe('简历板块解析', () => {
  it('从同一行的 PDF 碎片还原标题、学校与日期，并将个人经历和项目分开', () => {
    const part = (str, x, y, width) => ({ str, transform: [1, 0, 0, 1, x, y], width, height: 10 });
    const text = joinPdfTextItems([
      part('周同学', 10, 90, 30),
      part('教育', 10, 80, 20), part('背景', 30, 80, 20),
      part('某大学', 10, 70, 30), part('2027.0', 48, 70, 30), part('7', 78, 70, 5),
      part('个人经历', 10, 60, 40), part('组织开源学习小组', 10, 50, 80),
      part('项目经历', 10, 40, 40), part('搭建指标看板', 10, 30, 60),
    ]);
    expect(parseResumeFromText(text).documentSections).toEqual([
      { kind: 'preamble', title: '个人信息', body: '周同学' },
      { kind: 'education', title: '教育背景', body: '某大学 2027.07' },
      { kind: 'personal', title: '个人经历', body: '组织开源学习小组' },
      { kind: 'project', title: '项目经历', body: '搭建指标看板' },
    ]);
  });

  it('保留英文、自定义和没有标题的正文，避免误切正文里的标题词', () => {
    const text = 'Taylor Example\nEDUCATION\nExample University\n2. Internship Experience\nSupported research\n【开源贡献】\n提交文档\n项目经历很丰富';
    expect(parseResumeFromText(text).documentSections.map(({ kind, body }) => [kind, body])).toEqual([
      ['preamble', 'Taylor Example'],
      ['education', 'Example University'],
      ['internship', 'Supported research'],
      ['custom', '提交文档\n项目经历很丰富'],
    ]);
    expect(parseResumeFromText('只有正文。\n没有可识别标题。').documentSections).toEqual([
      { kind: 'full', title: '待归类原文', body: '只有正文。\n没有可识别标题。' },
    ]);
  });

  it('可重新识别从浏览器导出时映射为部首的中文标题', () => {
    expect(parseResumeFromText('个⼈经历\n志愿服务记录\n项⽬经历\n开源项目').documentSections.map(({ kind }) => kind))
      .toEqual(['personal', 'project']);
  });
});
