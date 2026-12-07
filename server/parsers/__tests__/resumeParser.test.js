import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import candidate from '../../../data/candidate.json';
import { extractTextFromPdf, PdfExtractError } from '../pdfExtract.js';
import { parseResumeFromJson, parseResumeFromText } from '../resumeParser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_PDF = path.resolve(__dirname, '../../../data/liming-resume-sample.pdf');

describe('简历 JSON 入口解析', () => {
  it('结构化档案解析出基本信息、技能与 4 段经历', () => {
    const parsed = parseResumeFromJson(candidate);
    expect(parsed.entry).toBe('json');
    expect(parsed.basic.name).toBe('李明');
    expect(parsed.basic.education).toBe('本科');
    expect(parsed.basic.cohort).toBe('2027 届');
    expect(parsed.skills).toHaveLength(candidate.skills.length);
    expect(parsed.experiences).toHaveLength(4);
  });

  it('每段经历都抽到动作词、量化指标与工具栈', () => {
    const parsed = parseResumeFromJson(candidate);
    for (const [index, exp] of parsed.experiences.entries()) {
      expect(exp.actionWords.length).toBeGreaterThan(0);
      expect(exp.metrics).toEqual(candidate.experiences[index].metrics);
      expect(exp.toolStack.length).toBeGreaterThan(0);
    }
  });

  it('JSON 入口解析两次结果深度一致（可复现性）', () => {
    expect(parseResumeFromJson(candidate)).toEqual(parseResumeFromJson(candidate));
  });
});

describe('简历 PDF 入口解析（本地 pdfjs）', () => {
  it('样例 PDF 提取结果与 JSON 入口核心字段一致', async () => {
    const buffer = fs.readFileSync(SAMPLE_PDF);
    const text = await extractTextFromPdf(buffer);
    expect(text).toContain('李明');

    const fromPdf = parseResumeFromText(text);
    const fromJson = parseResumeFromJson(candidate);

    expect(fromPdf.entry).toBe('pdf');
    expect(fromPdf.basic.name).toBe(fromJson.basic.name);
    expect(fromPdf.basic.education).toBe(fromJson.basic.education);
    expect(fromPdf.basic.cohort).toBe(fromJson.basic.cohort);
    expect(fromPdf.basic.targetDirections).toEqual(fromJson.basic.targetDirections);
    expect(fromPdf.basic.preferredCities).toEqual(fromJson.basic.preferredCities);
    expect(fromPdf.skills).toEqual(fromJson.skills);
    expect(fromPdf.experiences.length).toBe(fromJson.experiences.length);
    expect(fromPdf.experiences.map((e) => e.metrics)).toEqual(
      fromJson.experiences.map((e) => e.metrics),
    );
    expect(fromPdf.experiences.map((e) => e.actionWords)).toEqual(
      fromJson.experiences.map((e) => e.actionWords),
    );
  });

  it('损坏的 PDF 返回明确错误码而非静默空白', async () => {
    const broken = Buffer.from('not-a-real-pdf-content');
    await expect(extractTextFromPdf(broken)).rejects.toBeInstanceOf(PdfExtractError);
    await expect(extractTextFromPdf(broken)).rejects.toMatchObject({
      code: 'resume_pdf_extract_failed',
    });
  });
});
