// 循岗 EvidPath · S2 李明简历样例 PDF 生成器
// 内容直接读取 data/candidate.json 渲染，保证 PDF 与 JSON 档案完全一致、全部虚构。
// 仅本地依赖 pdfkit + 系统字体 Arial Unicode.ttf（覆盖中文字形），无在线服务。
// 用法：npm run gen:sample-pdf
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const FONT_PATH = '/Library/Fonts/Arial Unicode.ttf';
const OUT_PATH = path.join(DATA_DIR, 'liming-resume-sample.pdf');

const candidate = JSON.parse(
  fs.readFileSync(path.join(DATA_DIR, 'candidate.json'), 'utf-8'),
);

const doc = new PDFDocument({ size: 'A4', margin: 48 });
const stream = fs.createWriteStream(OUT_PATH);
doc.pipe(stream);

doc.registerFont('cjk', FONT_PATH);
doc.font('cjk');

// 标题
doc.fontSize(18).text('候选人简历（虚构演示样例）', { align: 'center' });
doc.moveDown(0.6);

// 基本信息
doc.fontSize(11);
doc.text(`姓名：${candidate.name}`);
doc.text(`学历：${candidate.education}　　届别：${candidate.cohort}`);
doc.text(`目标方向：${candidate.targetDirections.join('、')}`);
doc.text(`偏好城市：${candidate.preferredCities.join('、')}`);
doc.text(`技能清单：${candidate.skills.join('、')}`);
doc.moveDown(0.8);

// 经历
for (const exp of candidate.experiences) {
  doc.fontSize(13).text(`【${exp.kind}】${exp.name}｜${exp.role}｜${exp.period}`);
  doc.moveDown(0.3);
  doc.fontSize(11).text(`职责：${exp.description}`);
  doc.moveDown(0.2);
  doc.text('量化指标：');
  for (const metric of exp.metrics) {
    doc.text(`- ${metric}`, { indent: 12 });
  }
  doc.moveDown(0.7);
}

doc.end();
await new Promise((resolve, reject) => {
  stream.on('finish', resolve);
  stream.on('error', reject);
});

console.log(`[gen:sample-pdf] written ${path.relative(process.cwd(), OUT_PATH)}`);
