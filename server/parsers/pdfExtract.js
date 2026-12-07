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
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    pageTexts.push(content.items.map((item) => item.str).join('\n'));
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
