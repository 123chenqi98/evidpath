// 循岗 EvidPath · 生产形态单进程服务
// 单 Express 进程同源托管 Vite 构建产物（dist/）与 /api/*。
// 端口契约：监听 process.env.PORT（平台强制注入 8000），本地回退 3001。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const DATA_DIR = path.resolve(__dirname, '../data');
const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.disable('x-powered-by');

// 只读 JSON 种子：启动时一次性加载，运行期不写不换
function readSeed(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf-8'));
}
const jobsSeed = readSeed('jobs.json');
const candidateSeed = readSeed('candidate.json');

// ---- API ----
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'evidpath',
    runtime: process.version,
    platformPort: Number(process.env.PORT) || null,
  });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ source: 'fictional_seed', count: jobsSeed.length, items: jobsSeed });
});

app.get('/api/jobs/:id', (req, res) => {
  const hit = jobsSeed.find((job) => job.id === req.params.id);
  if (!hit) {
    return res.status(404).json({ error: 'job_not_found', id: req.params.id });
  }
  res.json({ source: 'fictional_seed', item: hit });
});

app.get('/api/candidate', (_req, res) => {
  res.json({ source: 'fictional_seed', item: candidateSeed });
});

// 未知 /api/* 一律返回 404 JSON（锁定契约，不回退 HTML）
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'api_not_found' });
});

// ---- 静态产物 + SPA 回退 ----
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));

  // 非 API 的 GET 路由全部回退入口页，由前端路由接管
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  // 未构建时给出明确提示，避免静默 404
  app.get('*', (_req, res) => {
    res
      .status(503)
      .json({ error: 'dist_not_built', hint: 'run `npm run build` before `npm start`' });
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[evidpath] listening on 0.0.0.0:${PORT} (node ${process.version})`);
});
