// S54 账号路由集成测试：真实 Express 子进程 + 临时 SQLite + 手工 Cookie jar。
// 覆盖：注册/登录/错误密码/重复用户名/登出 401、CSRF、跨用户 404、简历原件哈希、
// 默认版本切换、真实目录岗位建单、账号仪表盘、demo/reset 禁用、重启后数据与会话保留。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const API_PORT = 43961;
const BASE = `http://127.0.0.1:${API_PORT}`;
const SAMPLE_PDF = path.join(REPO_ROOT, 'data/liming-resume-sample.pdf');

class CookieJar {
  constructor() {
    this.token = null;
  }

  absorb(res) {
    const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const cookie of cookies) {
      const pair = cookie.split(';')[0];
      const index = pair.indexOf('=');
      if (index <= 0) continue;
      if (pair.slice(0, index).trim() === 'evidpath_session') {
        this.token = pair.slice(index + 1).trim() || null;
      }
    }
  }

  headers() {
    return this.token ? { cookie: `evidpath_session=${this.token}` } : {};
  }
}

let server;
let serverLogs = '';
let dataDir;

function startServer() {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      PORT: String(API_PORT),
      EVIDPATH_AUTH_ENABLED: '1',
      EVIDPATH_DATA_DIR: dataDir,
      EVIDPATH_COOKIE_SECURE: '0',
      // 模拟同机 nginx：只信任 loopback 直连发来的 XFF
      EVIDPATH_TRUST_PROXY_LOOPBACK: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => {
    serverLogs += chunk;
  });
  server.stderr.on('data', (chunk) => {
    serverLogs += chunk;
  });
  return waitForHealth();
}

async function waitForHealth() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const probe = await fetch(`${BASE}/api/health`);
      if (probe.ok) return probe;
    } catch {
      // 尚未就绪
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`账号模式测试服务启动失败：\n${serverLogs}`);
}

async function stopServer() {
  if (!server) return;
  const child = server;
  server = null;
  await new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill('SIGTERM');
    setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // 已退出
      }
      resolve();
    }, 3000);
  });
}

function jarRequest(jar, url, { method = 'GET', body, origin = BASE, headers = {} } = {}) {
  const mergedHeaders = { ...headers, ...jar.headers() };
  if (origin !== null) mergedHeaders.Origin = origin;
  if (body !== undefined) mergedHeaders['Content-Type'] = 'application/json';
  return fetch(`${BASE}${url}`, {
    method,
    headers: mergedHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  }).then((res) => {
    jar.absorb(res);
    return res;
  });
}

describe('S54 账号路由集成', () => {
  const jarA = new CookieJar();
  const jarA2 = new CookieJar();
  const jarB = new CookieJar();
  const state = { aliceId: null, resumeId: null, secondResumeId: null, appCount: 0 };

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidpath-auth-routes-'));
    await startServer();
  }, 30000);

  afterAll(async () => {
    await stopServer();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('health 暴露 authEnabled/storageType，不暴露数据目录；私有接口未登录 401', async () => {
    const health = await fetch(`${BASE}/api/health`);
    expect(health.status).toBe(200);
    const body = await health.json();
    expect(body.authEnabled).toBe(true);
    expect(body.storageType).toBe('sqlite');
    expect(JSON.stringify(body)).not.toContain(dataDir);

    for (const url of ['/api/applications', '/api/candidate', '/api/dashboard/overview', '/api/account/resumes']) {
      const res = await fetch(`${BASE}${url}`);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe('auth_required');
    }

    const me = await fetch(`${BASE}/api/auth/me`);
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ authenticated: false, user: null });
    expect(me.headers.get('cache-control')).toContain('no-store');
  });

  it('CSRF：缺少 Origin / Fetch Metadata 拒绝，跨站 Origin 拒绝', async () => {
    const missing = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nobody_1', password: 'password123' }),
    });
    expect(missing.status).toBe(403);
    expect((await missing.json()).error.code).toBe('csrf_origin_missing');

    const cross = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ username: 'nobody_1', password: 'password123' }),
    });
    expect(cross.status).toBe(403);
    expect((await cross.json()).error.code).toBe('csrf_origin_rejected');
  });

  it('同机 nginx 反代：不同 XFF 真实 IP 不共享 5 次/小时注册额度', async () => {
    const addresses = [
      '198.51.100.10',
      '198.51.100.11',
      '198.51.100.12',
      '198.51.100.13',
      '198.51.100.14',
    ];
    for (let index = 0; index < addresses.length; index += 1) {
      const res = await jarRequest(new CookieJar(), '/api/auth/register', {
        method: 'POST',
        headers: { 'x-forwarded-for': `10.0.0.${index + 1}, ${addresses[index]}` },
        body: { username: `proxy_user_${index}`, password: 'password123' },
      });
      expect(res.status).toBe(201);
    }
  });

  it('注册 A：201 + 公开字段 + HttpOnly Cookie；重复用户名 409；错误密码统一 401', async () => {
    const res = await jarRequest(jarA, '/api/auth/register', {
      method: 'POST',
      body: { username: 'alice_01', password: 'password123', nickname: '小A' },
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.authenticated).toBe(true);
    expect(Object.keys(body.user).sort()).toEqual(['id', 'nickname', 'username']);
    expect(body.user.username).toBe('alice_01');
    expect(jarA.token).toBeTruthy();
    state.aliceId = body.user.id;

    const setCookie = res.headers.getSetCookie()[0];
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(JSON.stringify(body)).not.toContain('scrypt');

    const duplicate = await jarRequest(jarA, '/api/auth/register', {
      method: 'POST',
      body: { username: 'ALICE_01', password: 'password123' },
    });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error.code).toBe('username_taken');

    const wrong = await jarRequest(new CookieJar(), '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_01', password: 'wrongpass1' },
    });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error).toEqual({
      code: 'invalid_credentials',
      message: '用户名或密码不正确',
    });
  });

  it('两个独立 Cookie jar 登录同一账号：都能读到同一份账号数据', async () => {
    const login = await jarRequest(jarA2, '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_01', password: 'password123' },
    });
    expect(login.status).toBe(200);
    expect((await login.json()).user.id).toBe(state.aliceId);
    expect(jarA2.token).not.toBe(jarA.token);

    const me = await jarRequest(jarA2, '/api/auth/me');
    expect((await me.json()).user.username).toBe('alice_01');

    const candidate = await jarRequest(jarA2, '/api/candidate');
    expect(candidate.status).toBe(200);
    const candidateBody = await candidate.json();
    expect(candidateBody.source).toBe('user_store');
    expect(candidateBody.item.id).toBe(state.aliceId);
    expect(candidateBody.item.name).toBe('');
  });

  it('档案保存按账号隔离：A 写入后 B 仍是空白档案', async () => {
    const save = await jarRequest(jarA, '/api/candidate', {
      method: 'PUT',
      body: {
        name: 'Alice',
        education: '硕士',
        cohort: '2027 届',
        targetDirections: ['数据分析'],
        preferredCities: ['杭州'],
        skills: ['SQL'],
        experiences: [],
      },
    });
    expect(save.status).toBe(200);
    const saved = await save.json();
    expect(saved.item.name).toBe('Alice');
    expect(saved.item.education).toBe('硕士');

    const registerB = await jarRequest(jarB, '/api/auth/register', {
      method: 'POST',
      body: { username: 'bob_02', password: 'password123', nickname: '小B' },
    });
    expect(registerB.status).toBe(201);
    const bob = (await registerB.json()).user;
    expect(bob.id).not.toBe(state.aliceId);

    const bobCandidate = await (await jarRequest(jarB, '/api/candidate')).json();
    expect(bobCandidate.item.name).toBe('');
    expect(bobCandidate.item.skills).toEqual([]);

    const bobPut = await jarRequest(jarB, '/api/candidate', {
      method: 'PUT',
      body: { name: 'Bob', education: '本科' },
    });
    expect(bobPut.status).toBe(200);
    expect((await bobPut.json()).item.name).toBe('Bob');

    const aliceAgain = await (await jarRequest(jarA, '/api/candidate')).json();
    expect(aliceAgain.item.name).toBe('Alice');
  });

  it('简历原件：A 保存后下载字节与 SHA256 一致；B 猜 ID 下载/详情 404', async () => {
    const pdf = fs.readFileSync(SAMPLE_PDF);
    const expectedSha = createHash('sha256').update(pdf).digest('hex');
    const payload = {
      name: '第一版',
      originalFilename: 'liming-resume-sample.pdf',
      base64: pdf.toString('base64'),
      parsed: { basic: { name: 'Alice' }, skills: ['SQL'], experiences: [] },
      edited: {
        version: 1,
        sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: 'Alice' }],
      },
    };
    const res = await jarRequest(jarA, '/api/account/resumes', { method: 'POST', body: payload });
    expect(res.status).toBe(201);
    const item = (await res.json()).item;
    expect(item.sha256).toBe(expectedSha);
    expect(item.isDefault).toBe(true);
    state.resumeId = item.id;

    const list = await (await jarRequest(jarA, '/api/account/resumes')).json();
    expect(list.count).toBe(1);
    expect(list.items[0].sha256).toBe(expectedSha);
    expect(list.items[0]).not.toHaveProperty('original');

    const download = await jarRequest(jarA, `/api/account/resumes/${item.id}/original`);
    expect(download.status).toBe(200);
    const downloaded = Buffer.from(await download.arrayBuffer());
    expect(downloaded.equals(pdf)).toBe(true);
    expect(createHash('sha256').update(downloaded).digest('hex')).toBe(expectedSha);

    const guessed = await jarRequest(jarB, `/api/account/resumes/${item.id}/original`);
    expect(guessed.status).toBe(404);
    expect((await guessed.json()).error.code).toBe('resume_not_found');
    const guessedDetail = await jarRequest(jarB, `/api/account/resumes/${item.id}`);
    expect(guessedDetail.status).toBe(404);

    const detail = await (await jarRequest(jarA, `/api/account/resumes/${item.id}`)).json();
    expect(detail.item.edited.sections[0].body).toBe('Alice');
  });

  it('默认版本切换：第二个版本设为默认后列表仅剩一个默认；删除/改默认均需所有者', async () => {
    const pdf = fs.readFileSync(SAMPLE_PDF);
    const payload = {
      name: '第二版',
      originalFilename: 'alice-v2.pdf',
      base64: pdf.toString('base64'),
      parsed: { basic: { name: 'Alice' }, skills: ['SQL', 'Excel'], experiences: [] },
      edited: { version: 1, sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: 'Alice v2' }] },
    };
    const created = await jarRequest(jarA, '/api/account/resumes', { method: 'POST', body: payload });
    expect(created.status).toBe(201);
    state.secondResumeId = (await created.json()).item.id;

    const setDefault = await jarRequest(jarA, `/api/account/resumes/${state.secondResumeId}/default`, {
      method: 'POST',
    });
    expect(setDefault.status).toBe(200);
    expect((await setDefault.json()).item.isDefault).toBe(true);

    const list = await (await jarRequest(jarA, '/api/account/resumes')).json();
    expect(list.count).toBe(2);
    expect(list.items.filter((item) => item.isDefault)).toHaveLength(1);

    const bobDefault = await jarRequest(jarB, `/api/account/resumes/${state.secondResumeId}/default`, {
      method: 'POST',
    });
    expect(bobDefault.status).toBe(404);
  });

  it('2MB–5MB 原 PDF 可上传：账号路由 8MB JSON 解析不受全局 2MB 限制；>5MB 明确 413', async () => {
    const largePdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(2 * 1024 * 1024 + 200 * 1024, 0x20),
      Buffer.from('\n%%EOF\n'),
    ]);
    const res = await jarRequest(jarA, '/api/account/resumes', {
      method: 'POST',
      body: {
        name: '大文件版本',
        originalFilename: 'large.pdf',
        base64: largePdf.toString('base64'),
        parsed: { basic: { name: 'Alice' }, skills: [], experiences: [] },
        edited: {
          version: 1,
          sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: 'Alice' }],
        },
      },
    });
    expect(res.status).toBe(201);
    const item = (await res.json()).item;
    expect(item.fileSize).toBe(largePdf.length);
    expect(item.fileSize).toBeGreaterThan(2 * 1024 * 1024);

    const tooLarge = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(5 * 1024 * 1024 + 1024, 0x20),
    ]);
    const rejected = await jarRequest(jarA, '/api/account/resumes', {
      method: 'POST',
      body: {
        name: '超大版本',
        originalFilename: 'too-large.pdf',
        base64: tooLarge.toString('base64'),
        parsed: { basic: { name: 'Alice' }, skills: [], experiences: [] },
        edited: { version: 1, sections: [] },
      },
    });
    expect(rejected.status).toBe(413);
    expect((await rejected.json()).error.code).toBe('resume_too_large');
  });

  it('个人投递：真实目录任意两个岗位均可建单，快照岗位与默认简历；B 完全隔离', async () => {
    const catalog = await (await fetch(`${BASE}/api/jobs`)).json();
    const realJobs = catalog.items.filter((job) => job.origin?.kind === 'remote');
    expect(realJobs.length).toBeGreaterThan(1);
    const [firstJob, realJob] = realJobs;

    const seedApp = await jarRequest(jarA, '/api/applications', {
      method: 'POST',
      body: { jobId: firstJob.id, note: '第一个真实岗位' },
    });
    expect(seedApp.status).toBe(201);
    const seedItem = (await seedApp.json()).item;
    expect(seedItem.status).toBe('待投递');
    expect(seedItem.job.title).toBe(firstJob.title);
    expect(seedItem.resumeVersion).toEqual({ id: state.secondResumeId, name: '第二版' });

    const duplicate = await jarRequest(jarA, '/api/applications', {
      method: 'POST',
      body: { jobId: firstJob.id },
    });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error.code).toBe('duplicate_active_application');

    const realApp = await jarRequest(jarA, '/api/applications', {
      method: 'POST',
      body: { jobId: realJob.id, note: '外部投递入口，不是本站代投' },
    });
    expect(realApp.status).toBe(201);
    const realItem = (await realApp.json()).item;
    expect(realItem.job.title).toBe(realJob.title);
    expect(realItem.job.company).toBe(realJob.company);
    expect(realItem.status).toBe('待投递');

    const aliceList = await (await jarRequest(jarA, '/api/applications')).json();
    expect(aliceList.count).toBe(2);
    state.appCount = aliceList.count;

    const bobList = await (await jarRequest(jarB, '/api/applications')).json();
    expect(bobList.count).toBe(0);

    const bobPatch = await jarRequest(jarB, `/api/applications/${seedItem.id}`, {
      method: 'PATCH',
      body: { status: '已投递' },
    });
    expect(bobPatch.status).toBe(404);
    const bobDelete = await jarRequest(jarB, `/api/applications/${seedItem.id}`, { method: 'DELETE' });
    expect(bobDelete.status).toBe(404);

    const advanced = await jarRequest(jarA, `/api/applications/${seedItem.id}`, {
      method: 'PATCH',
      body: { status: '已投递' },
    });
    expect(advanced.status).toBe(200);
    const advancedBody = await advanced.json();
    expect(advancedBody.item.status).toBe('已投递');
    expect(typeof advancedBody.item.appliedAt).toBe('string');
  });

  it('账号仪表盘只聚合本人投递；demo/reset 固定 403', async () => {
    const overview = await jarRequest(jarA, '/api/dashboard/overview');
    expect(overview.status).toBe(200);
    const body = await overview.json();
    expect(body.source).toBe('user_store');
    expect(body.item.funnel.total).toBe(state.appCount);
    expect(body.item.funnel.stages.reduce((sum, stage) => sum + stage.count, 0)).toBe(state.appCount);
    // S62：岗位集合只来自本人投递过的岗位（去重），不是整份万级目录
    expect(body.item.scoreDistribution.jobScores).toHaveLength(state.appCount);
    expect(body.item.todos).toHaveLength(state.appCount);
    expect(
      body.item.todos.every((todo) => typeof todo.title === 'string' && todo.title.length > 0),
    ).toBe(true);
    expect(body.item.scoreDistribution.matchedJobCount).toBeGreaterThan(0);
    expect(body.item.capabilityGaps.length).toBeGreaterThan(0);

    const bobOverview = await (await jarRequest(jarB, '/api/dashboard/overview')).json();
    expect(bobOverview.item.funnel.total).toBe(0);
    expect(bobOverview.item.scoreDistribution.jobScores).toEqual([]);
    expect(bobOverview.item.todos).toEqual([]);

    const reset = await jarRequest(jarB, '/api/demo/reset', { method: 'POST' });
    expect(reset.status).toBe(403);
    expect((await reset.json()).error.code).toBe('demo_reset_disabled');
  });

  it('登出销毁 session：旧 jar 访问私有接口 401；另一个设备 jar 仍有效', async () => {
    const logout = await jarRequest(jarA, '/api/auth/logout', { method: 'POST' });
    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({ authenticated: false });

    const after = await jarRequest(jarA, '/api/applications');
    expect(after.status).toBe(401);

    const otherDevice = await jarRequest(jarA2, '/api/applications');
    expect(otherDevice.status).toBe(200);
    expect((await otherDevice.json()).count).toBe(state.appCount);
  });

  it('服务完全停启后：SQLite 数据、简历原件哈希与未过期 session 均保留', async () => {
    await stopServer();
    await startServer();

    const me = await jarRequest(jarA2, '/api/auth/me');
    expect(me.status).toBe(200);
    expect((await me.json()).user.id).toBe(state.aliceId);

    const candidate = await (await jarRequest(jarA2, '/api/candidate')).json();
    expect(candidate.item.name).toBe('Alice');

    const apps = await (await jarRequest(jarA2, '/api/applications')).json();
    expect(apps.count).toBe(state.appCount);

    const resume = await jarRequest(jarA2, `/api/account/resumes/${state.resumeId}/original`);
    expect(resume.status).toBe(200);
    const pdf = fs.readFileSync(SAMPLE_PDF);
    expect(createHash('sha256').update(Buffer.from(await resume.arrayBuffer())).digest('hex')).toBe(
      createHash('sha256').update(pdf).digest('hex'),
    );

    const relogin = await jarRequest(new CookieJar(), '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_01', password: 'password123' },
    });
    expect(relogin.status).toBe(200);

    // S62：重启后账号仪表盘口径不变——岗位仍只来自本人投递，待办标题与匹配结果保留
    const dashboard = await (await jarRequest(jarA2, '/api/dashboard/overview')).json();
    expect(dashboard.item.funnel.total).toBe(state.appCount);
    expect(dashboard.item.scoreDistribution.jobScores).toHaveLength(state.appCount);
    expect(
      dashboard.item.todos.every((todo) => typeof todo.title === 'string' && todo.title.length > 0),
    ).toBe(true);
  });

  it('服务端日志与响应不回显密码、哈希或 session token', () => {
    expect(serverLogs).not.toContain('password123');
    expect(serverLogs).not.toContain('scrypt');
    expect(serverLogs).not.toContain(jarA2.token ?? 'unreachable-token');
  });
});
