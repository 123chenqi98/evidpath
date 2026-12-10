// S28b 请求档案校验与 9 条引擎路由注入测试。
// 范式说明：项目无 supertest 依赖且零新增依赖，路由级用例以子进程在临时端口拉起真实
// Express 服务（与任务书第六节冒烟同方法论），用 Node 全局 fetch 打 HTTP 请求；
// 子进程显式剥离 LLM 环境变量，强制走确定性离线路径，测试不产生任何 LLM 调用。
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import seed from '../../../data/candidate.json';
import jobs from '../../../data/jobs.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { scoreD2 } from '../../scoring/ruleEngine.js';
import { CandidateStoreError, validateCandidate } from '../profileRules.js';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 与服务端单例同形的合法档案 */
const candidateA = clone(seed);
/** 差异化档案：改名/学历/届别/城市，技能集清空，经历整体替换，仍为合法 Candidate */
const candidateB = {
  ...clone(seed),
  name: '王芳',
  education: '硕士',
  cohort: '2026 届',
  preferredCities: ['北京'],
  skills: [],
  experiences: [
    {
      kind: '项目',
      name: '校外课程项目',
      role: '',
      period: '',
      description: '独立完成经营分析课程项目',
      metrics: ['输出 1 份完整分析报告'],
    },
  ],
};
/** 非法档案：学历不在四值枚举内 */
const invalidCandidate = { ...clone(seed), education: '高中' };

const job1 = jobs.find((job) => job.id === 'JOB-001');

/* ------------------------------ 纯函数：validateCandidate ------------------------------ */

describe('validateCandidate · 合法档案与引用隔离', () => {
  it('种子档案合法，返回结果与入参深相等', () => {
    expect(validateCandidate(candidateA)).toEqual(seed);
  });

  it('返回深拷贝：篡改返回值不污染入参，再次校验仍与原档案一致', () => {
    const result = validateCandidate(candidateA);
    result.name = '被外部篡改';
    result.skills.push('黑客技能');
    result.experiences[0].name = '篡改经历';
    expect(validateCandidate(candidateA)).toEqual(seed);
    expect(candidateA.name).toBe(seed.name);
  });

  it('不做字段回落：缺字段的部分对象直接判非法（区别于 normalizeCandidatePatch）', () => {
    const partial = { ...clone(seed) };
    delete partial.skills;
    expect(() => validateCandidate(partial)).toThrowError(
      expect.objectContaining({ code: 'invalid_request_body' }),
    );
  });
});

describe('validateCandidate · 非法输入统一 invalid_request_body', () => {
  function expectInvalid(fn) {
    try {
      fn();
      throw new Error('应当抛错但未抛');
    } catch (err) {
      expect(err).toBeInstanceOf(CandidateStoreError);
      expect(err.code).toBe('invalid_request_body');
      expect(typeof err.message).toBe('string');
      expect(err.message.length).toBeGreaterThan(0);
    }
  }

  it('非对象（null/字符串/数组）抛 invalid_request_body', () => {
    expectInvalid(() => validateCandidate(null));
    expectInvalid(() => validateCandidate('not-object'));
    expectInvalid(() => validateCandidate([]));
  });

  it('name 缺失、空串、纯空格均非法', () => {
    expectInvalid(() => validateCandidate({ ...clone(seed), name: undefined }));
    expectInvalid(() => validateCandidate({ ...clone(seed), name: '' }));
    expectInvalid(() => validateCandidate({ ...clone(seed), name: '   ' }));
  });

  it('坏学历枚举统一 invalid_request_body（不沿用 normalizeCandidatePatch 的 invalid_education）', () => {
    expectInvalid(() => validateCandidate(invalidCandidate));
  });

  it('cohort 非字符串非法', () => {
    expectInvalid(() => validateCandidate({ ...clone(seed), cohort: 2027 }));
  });

  it('三个字符串数组字段：非数组或元素非字符串均非法', () => {
    expectInvalid(() => validateCandidate({ ...clone(seed), skills: 'SQL,Python' }));
    expectInvalid(() => validateCandidate({ ...clone(seed), targetDirections: null }));
    expectInvalid(() => validateCandidate({ ...clone(seed), preferredCities: ['杭州', 123] }));
  });

  it('experiences 非数组非法', () => {
    expectInvalid(() => validateCandidate({ ...clone(seed), experiences: {} }));
  });

  it('经历项非对象、kind 坏枚举、name 为空、metrics 非字符串数组均非法', () => {
    expectInvalid(() =>
      validateCandidate({ ...clone(seed), experiences: ['not-object'] }),
    );
    expectInvalid(() =>
      validateCandidate({
        ...clone(seed),
        experiences: [{ kind: '兼职', name: '某组织', metrics: [] }],
      }),
    );
    expectInvalid(() =>
      validateCandidate({
        ...clone(seed),
        experiences: [{ kind: '实习', name: '  ', metrics: [] }],
      }),
    );
    expectInvalid(() =>
      validateCandidate({
        ...clone(seed),
        experiences: [{ kind: '实习', name: '某组织', metrics: ['指标', 1] }],
      }),
    );
  });
});

/* ------------------------------ 路由级：临时端口真实服务 ------------------------------ */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const PORT = 43928;
const BASE = `http://127.0.0.1:${PORT}`;

let server;

function profileHeader(candidate) {
  return { 'x-candidate-profile': encodeURIComponent(JSON.stringify(candidate)) };
}

function postJson(url, body) {
  return fetch(`${BASE}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function expectEnvelope400(res) {
  expect(res.status).toBe(400);
  return res.json().then((body) => {
    expect(body).toEqual({
      error: { code: 'invalid_request_body', message: expect.any(String) },
    });
  });
}

describe('路由级 · 临时端口真实服务注入闭环', () => {
  beforeAll(async () => {
    const env = { ...process.env, PORT: String(PORT) };
    // 剥离 LLM 变量：强制离线确定性路径，本测试零 LLM 调用
    delete env.EVIDPATH_LLM_BASE_URL;
    delete env.EVIDPATH_LLM_API_KEY;
    delete env.EVIDPATH_LLM_MODEL;
    server = spawn(process.execPath, ['server/index.js'], {
      cwd: REPO_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    server.stdout.on('data', (chunk) => {
      logs += chunk;
    });
    server.stderr.on('data', (chunk) => {
      logs += chunk;
    });

    const deadline = Date.now() + 10000;
    let healthy = false;
    while (Date.now() < deadline) {
      try {
        const probe = await fetch(`${BASE}/api/health`);
        if (probe.ok) {
          healthy = true;
          break;
        }
      } catch {
        // 服务尚未起来，继续轮询
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!healthy) {
      throw new Error(`临时测试服务启动失败：\n${logs}`);
    }
  }, 15000);

  afterAll(() => {
    server?.kill('SIGTERM');
  });

  it('健康检查 200', async () => {
    const res = await fetch(`${BASE}/api/health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ status: 'ok' });
  });

  it('POST match 不带 candidate 与服务端单例基线一致', async () => {
    const res = await postJson('/api/match/JOB-001', {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.degraded).toBe(true);
    expect(body.item.totalScore).toBe(91);
    expect(body.item.candidateId).toBe(seed.id);
  });

  it('POST match 带合法 candidate 返回 200（离线 fixture 与档案无关，引擎内部逻辑不改）', async () => {
    const baseline = await postJson('/api/match/JOB-001', {}).then((r) => r.json());
    const res = await postJson('/api/match/JOB-001', { candidate: candidateB });
    expect(res.status).toBe(200);
    const body = await res.json();
    // 无 LLM 密钥时 getMatch 契约就是返回静态 fixture，档案差异不改变降级产物
    expect(body.item).toEqual(baseline.item);
  });

  it('技能集差异在规则评分层确定性生效：candidateA 的 D2 分高于技能清空的 candidateB', () => {
    const parsedJob = parseJobProfile(job1);
    const scoreA = scoreD2(job1, parsedJob, candidateA).score;
    const scoreB = scoreD2(job1, parsedJob, candidateB).score;
    expect(scoreA).toBe(79);
    expect(scoreB).toBe(15);
    expect(scoreA).toBeGreaterThan(scoreB);
  });

  it('POST match 非法 candidate 与显式 null 均回 400 统一信封', async () => {
    await expectEnvelope400(await postJson('/api/match/JOB-001', { candidate: invalidCandidate }));
    await expectEnvelope400(await postJson('/api/match/JOB-001', { candidate: null }));
  });

  it('POST plan / interview 非法 candidate 同样回 400，证明两条路由注入接线生效', async () => {
    await expectEnvelope400(await postJson('/api/plan/JOB-001', { candidate: invalidCandidate }));
    await expectEnvelope400(
      await postJson('/api/interview/JOB-001', { candidate: invalidCandidate }),
    );
  });

  it('GET dashboard 无头走单例基线，合法 header 返回 200', async () => {
    const baseline = await fetch(`${BASE}/api/dashboard/overview`);
    expect(baseline.status).toBe(200);
    const baselineBody = await baseline.json();

    const withHeader = await fetch(`${BASE}/api/dashboard/overview`, {
      headers: profileHeader(candidateB),
    });
    expect(withHeader.status).toBe(200);
    const injectedBody = await withHeader.json();
    expect(injectedBody.item.funnel.total).toBe(baselineBody.item.funnel.total);
  });

  it('GET dashboard 坏编码、坏 JSON、超 8KB header 一律 400 信封', async () => {
    const badEncoding = await fetch(`${BASE}/api/dashboard/overview`, {
      headers: { 'x-candidate-profile': '%ZZ' },
    });
    await expectEnvelope400(badEncoding);

    const badJson = await fetch(`${BASE}/api/dashboard/overview`, {
      headers: { 'x-candidate-profile': encodeURIComponent('{broken-json') },
    });
    await expectEnvelope400(badJson);

    const hugeCandidate = { ...clone(seed), cohort: 'x'.repeat(8200) };
    const hugeHeader = encodeURIComponent(JSON.stringify(hugeCandidate));
    expect(hugeHeader.length).toBeGreaterThan(8 * 1024);
    const tooLarge = await fetch(`${BASE}/api/dashboard/overview`, {
      headers: { 'x-candidate-profile': hugeHeader },
    });
    await expectEnvelope400(tooLarge);
  });

  it('POST compare 合法注入 200 且 candidateId 随档案，非法注入 400；csv 路由非法同样 400', async () => {
    const ok = await postJson('/api/compare', { jobIds: ['JOB-001', 'JOB-002'], candidate: candidateB });
    expect(ok.status).toBe(200);
    const okBody = await ok.json();
    expect(okBody.item.candidateId).toBe(seed.id);
    expect(okBody.item.rows).toHaveLength(2);

    await expectEnvelope400(
      await postJson('/api/compare', { jobIds: ['JOB-001', 'JOB-002'], candidate: invalidCandidate }),
    );
    await expectEnvelope400(
      await postJson('/api/compare/csv', {
        jobIds: ['JOB-001', 'JOB-002'],
        candidate: invalidCandidate,
      }),
    );
  });

  it('POST cluster screen 阶段结果随档案变化：A 三项全过，B 届别/城市不过', async () => {
    const [resA, resB] = await Promise.all([
      postJson('/api/cluster/JOB-001/stages/screen/run', { candidate: candidateA }),
      postJson('/api/cluster/JOB-001/stages/screen/run', { candidate: candidateB }),
    ]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const bodyA = await resA.json();
    const bodyB = await resB.json();

    const checksA = bodyA.item.output.checks;
    const checksB = bodyB.item.output.checks;
    expect(bodyA.item.output.allPassed).toBe(true);
    expect(bodyB.item.output.allPassed).toBe(false);
    expect(checksA.map((check) => check.actual)).not.toEqual(
      checksB.map((check) => check.actual),
    );
    expect(checksA.find((check) => check.gate === 'education').actual).toBe('本科');
    expect(checksB.find((check) => check.gate === 'education').actual).toBe('硕士');
    expect(checksB.find((check) => check.gate === 'cohort').pass).toBe(false);
    expect(checksB.find((check) => check.gate === 'city').pass).toBe(false);
  });

  it('POST cluster 任意阶段非法 candidate 回 400', async () => {
    await expectEnvelope400(
      await postJson('/api/cluster/JOB-001/stages/diagnose/run', { candidate: invalidCandidate }),
    );
  });

  it('GET battle-pack 候选人姓名随 header 档案变化，坏 header 回 400', async () => {
    const [packA, packB] = await Promise.all([
      fetch(`${BASE}/api/cluster/JOB-001/battle-pack`, { headers: profileHeader(candidateA) }),
      fetch(`${BASE}/api/cluster/JOB-001/battle-pack`, { headers: profileHeader(candidateB) }),
    ]);
    expect(packA.status).toBe(200);
    expect(packB.status).toBe(200);
    const bodyA = await packA.json();
    const bodyB = await packB.json();
    expect(bodyA.item.candidateName).toBe('李明');
    expect(bodyB.item.candidateName).toBe('王芳');
    expect(bodyA.item.candidateName).not.toBe(bodyB.item.candidateName);

    await expectEnvelope400(
      await fetch(`${BASE}/api/cluster/JOB-001/battle-pack`, {
        headers: { 'x-candidate-profile': '%ZZ' },
      }),
    );
  });

  it('GET battle-pack.md 渲染内容随 header 档案变化', async () => {
    const [mdA, mdB] = await Promise.all([
      fetch(`${BASE}/api/cluster/JOB-001/battle-pack.md`, { headers: profileHeader(candidateA) }),
      fetch(`${BASE}/api/cluster/JOB-001/battle-pack.md`, { headers: profileHeader(candidateB) }),
    ]);
    expect(mdA.status).toBe(200);
    expect(mdB.status).toBe(200);
    const textA = await mdA.text();
    const textB = await mdB.text();
    expect(textA).toContain('候选人：李明');
    expect(textB).toContain('候选人：王芳');
    expect(textA).not.toBe(textB);
  });

  it('隔离性：非法/注入请求均不污染服务端单例，无 candidate 请求结果始终不变', async () => {
    const singleton = await fetch(`${BASE}/api/candidate`);
    const singletonBody = await singleton.json();
    expect(singletonBody.item.name).toBe('李明');
    expect(singletonBody.edited).toBe(false);

    const before = await postJson('/api/match/JOB-001', {}).then((r) => r.json());
    // 再来一轮非法 + 注入请求
    await postJson('/api/match/JOB-001', { candidate: invalidCandidate });
    await postJson('/api/match/JOB-001', { candidate: candidateB });
    await fetch(`${BASE}/api/dashboard/overview`, {
      headers: { 'x-candidate-profile': '%ZZ' },
    });
    const after = await postJson('/api/match/JOB-001', {}).then((r) => r.json());
    expect(after.item).toEqual(before.item);

    const singletonAgain = await fetch(`${BASE}/api/candidate`).then((r) => r.json());
    expect(singletonAgain).toEqual(singletonBody);
  });
});
