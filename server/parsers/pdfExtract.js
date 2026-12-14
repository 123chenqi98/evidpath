// 循岗 EvidPath · S2 本地 PDF 文本提取（pdfjs-dist，纯本地依赖，无在线服务）
// 失败一律抛出带 error.code 的明确错误，由路由转成对应 HTTP 状态码，禁止静默空白。
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

export class PdfExtractError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'PdfExtractError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

/** PDF 文本项是字形片段；按原有读取顺序合并同一基线，避免日期、邮箱和标题被拆开。 */
export function joinPdfTextItems(items) {
  const lines = [];
  let line = '';
  let previous;
  const flush = () => {
    if (line.trim()) lines.push(line.trim());
    line = '';
    previous = undefined;
  };
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.transform) continue;
    if (!item.str) {
      if (item.hasEOL) flush();
      continue;
    }
    const [,,,, x, y] = item.transform;
    if (previous && (Math.abs(y - previous.y) > 2 || x < previous.x - 3)) flush();
    if (previous && !/\s$/.test(line) && !/^\s/.test(item.str) &&
        x - previous.end > Math.max(1.2, (item.height || 0) * 0.17)) line += ' ';
    line += item.str.replace(/ {3,}/g, '  ');
    previous = { x, y, end: x + (item.width || 0) };
    if (item.hasEOL) flush();
  }
  flush();
  return lines.join('\n');
}

export async function extractTextFromPdf(buffer) {
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
    }).promise;
  } catch (cause) {
    throw new PdfExtractError(
      'resume_pdf_extract_failed',
      'PDF 解析失败，请确认上传的是未加密的文本型 PDF',
      cause,
    );
  }

  const pageTexts = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      pageTexts.push(joinPdfTextItems(content.items));
    }
  } catch (cause) {
    throw new PdfExtractError('resume_pdf_extract_failed', '无法读取 PDF 页面，请重新导出一份文本型 PDF', cause);
  } finally {
    await doc.destroy();
  }

  const text = pageTexts
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!text) {
    throw new PdfExtractError(
      'resume_pdf_empty',
      '未从 PDF 中提取到文本，可能是扫描件或图片型 PDF',
    );
  }
  return text;
}
