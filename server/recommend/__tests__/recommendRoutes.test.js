// S55 路由级 · POST /api/resume/recommend：沿用 assistantRoutes.test.js 的零依赖范式，
// 子进程在临时端口拉起真实 Express，用 Node 全局 fetch 发请求。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
/** 与既有路由级用例端口（43928 / 43951 / 43952 / 43979）错开 */
const API_PORT = 43964;
const BASE = `http://127.0.0.1:${API_PORT}`;

const RESUME = [
  '个人信息',
  '林一',
  '教育背景',
  '宁海大学 学士 2023.09-2027.06',
  '实习经历',
  '云帆零售 数据分析实习生 2026.03-2026.06',
  '负责经营日报，用 SQL 重构取数口径，取数从 4 小时降至 20 分钟',
  '专业技能',
  'SQL、Excel',
].join('\n');

let server;
let serverLogs = '';

function postJson(body) {
  return fetch(`${BASE}/api/resume/recommend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('路由级 · POST /api/resume/recommend', () => {
  beforeAll(async () => {
    const env = { ...process.env, PORT: String(API_PORT) };
    delete env.EVIDPATH_LLM_BASE_URL;
    delete env.EVIDPATH_LLM_API_KEY;
    delete env.EVIDPATH_LLM_MODEL;
    server = spawn(process.execPath, ['server/index.js'], {
      cwd: REPO_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (chunk) => {
      serverLogs += chunk;
    });
    server.stderr.on('data', (chunk) => {
      serverLogs += chunk;
    });
    const deadline = Date.now() + 10000;
    let healthy = false;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(`${BASE}/api/health`)).ok) {
          healthy = true;
          break;
        }
      } catch {
        // 服务尚未就绪，继续轮询
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!healthy) throw new Error(`临时测试服务启动失败：\n${serverLogs}`);
  }, 20000);

  afterAll(async () => {
    server?.kill('SIGTERM');
  });

  it('简历可识别学历：200 信封对真实目录全量打分，只回传排序靠前的一页', async () => {
    const catalog = await (await fetch(`${BASE}/api/jobs`)).json();
    const res = await postJson({ resumeText: RESUME });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('real_catalog');
    expect(body.engineVersion).toBe('recommend-engine/v1');
    // jobCount/passedCount 是真实目录全量口径，items 只是排序靠前的一页
    expect(body.item.jobCount).toBe(catalog.count);
    expect(body.item.items).toHaveLength(20);
    expect(body.item.passedCount).toBeLessThanOrEqual(catalog.count);
    expect(body.item.items.map((item) => item.rank)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    expect(body.item.candidate.education).toBe('本科');
    // 推荐结果必须全部指向真实快照岗位，不得出现任何本地种子岗
    expect(body.item.items.every((item) => item.jobId.startsWith('AJOB-'))).toBe(true);
  });

  it('学历未识别：400 + {error:{code,message}}；带合法 education 覆盖后 200', async () => {
    const rejected = await postJson({ resumeText: '项目经历\n某项目 2026.01-2026.02\n负责报表' });
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error.code).toBe('invalid_request_body');

    const accepted = await postJson({
      resumeText: '项目经历\n某项目 2026.01-2026.02\n负责报表',
      education: '硕士',
    });
    expect(accepted.status).toBe(200);
    expect((await accepted.json()).item.candidate.education).toBe('硕士');
  });

  it('education 非法 → 400 invalid_education；正文为空 → 400 invalid_request_body，均非 500', async () => {
    const badEducation = await postJson({ resumeText: RESUME, education: '研究生' });
    expect(badEducation.status).toBe(400);
    expect((await badEducation.json()).error.code).toBe('invalid_education');

    const empty = await postJson({ resumeText: '   ' });
    expect(empty.status).toBe(400);
    expect((await empty.json()).error.code).toBe('invalid_request_body');
  });
});
