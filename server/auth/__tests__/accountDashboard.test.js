// S62 账号模式仪表盘路由级测试：用测试 jobCatalog 提供固定岗位，断言账号仪表盘的岗位口径与隔离。
// 覆盖：
// 1. 岗位集合只来自「当前账号投递过的岗位」，去重后经 jobCatalog.findJob 取快照，不遍历目录；
// 2. 待办标题、匹配岗位数、能力缺口均有真实数据；
// 3. 单岗匹配失败只降级该岗；
// 4. A/B 账号互不可见，档案为空降级 profile_incomplete；
// 5. 退出后私有仪表盘接口 401。
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthRuntime } from '../runtime.js';
import { createAccountRouter } from '../router.js';
import { buildOverview } from '../../dashboard/dashboardEngine.js';
import { buildRuleMatch } from '../../jobs/jobEngine.js';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';

// 测试目录：两个固定岗位（A 全部投递）+ 一个仅供 B 的岗位（验证隔离）
const TEST_JOBS = [
  {
    id: 'JOB-T01',
    title: '数据分析实习生',
    company: '示例数据科技',
    city: '杭州',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    jdRawText:
      '岗位职责：负责业务数据分析与看板搭建。任职要求：本科及以上学历，熟悉 SQL 与 Python。',
    origin: { kind: 'remote', applyUrl: 'https://example.com/jobs/T01', sourceLabel: '测试岗位目录' },
  },
  {
    id: 'JOB-T02',
    title: '前端开发实习生',
    company: '示例前端科技',
    city: '北京',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    jdRawText: '岗位职责：负责 React 组件开发与页面性能优化。任职要求：本科及以上学历，熟悉 TypeScript 与 React。',
    origin: { kind: 'remote', applyUrl: 'https://example.com/jobs/T02', sourceLabel: '测试岗位目录' },
  },
  {
    id: 'JOB-T03',
    title: '产品运营实习生',
    company: '示例运营科技',
    city: '上海',
    educationRequired: '本科',
    cohortRequired: '2027 届',
    jdRawText: '岗位职责：负责社区活动策划与内容运营。任职要求：本科及以上学历，熟悉 Excel。',
    origin: { kind: 'remote', applyUrl: 'https://example.com/jobs/T03', sourceLabel: '测试岗位目录' },
  },
];

const A_JOB_IDS = ['JOB-T01', 'JOB-T02'];
const TITLE_BY_JOB = new Map(TEST_JOBS.map((job) => [job.id, job.title]));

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

describe('S62 账号模式仪表盘口径', () => {
  const jarA = new CookieJar();
  const jarB = new CookieJar();
  // 单岗失败开关：只让指定岗位的匹配抛错，验证「只降级该岗」
  const matchState = { failJobId: null };
  const catalogCalls = [];

  let dataDir;
  let auth;
  let server;
  let base;

  /** 测试 jobCatalog：只提供固定岗位，并记录被查询过的 jobId（用于断言不遍历目录） */
  const jobCatalog = {
    async findJob(id) {
      catalogCalls.push(id);
      const hit = TEST_JOBS.find((job) => job.id === id);
      return hit ? JSON.parse(JSON.stringify(hit)) : null;
    },
  };

  async function getMatch(input) {
    if (matchState.failJobId && input.job.id === matchState.failJobId) {
      throw new Error('fixture match failure');
    }
    return buildRuleMatch(input);
  }

  function request(jar, url, { method = 'GET', body } = {}) {
    const headers = { Origin: base, ...jar.headers() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(`${base}${url}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then((res) => {
      jar.absorb(res);
      return res;
    });
  }

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidpath-account-dashboard-'));
    auth = await createAuthRuntime({
      env: {
        EVIDPATH_AUTH_ENABLED: '1',
        EVIDPATH_DATA_DIR: dataDir,
        EVIDPATH_COOKIE_SECURE: '0',
      },
    });
    const app = express();
    app.use(
      '/api',
      auth.csrfGuard,
      auth.attachSession,
      createAccountRouter({
        auth,
        // 与生产一致：账号路由不再持有任何种子岗位
        jobsSeed: [],
        jobCatalog,
        getMatch,
        parseJobProfile,
        parseResumeFromJson,
        buildOverview,
      }),
    );
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    auth?.db.close();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('仪表盘只算本人投递岗位：待办标题、匹配岗位数、能力缺口均有真实数据', async () => {
    const registerA = await request(jarA, '/api/auth/register', {
      method: 'POST',
      body: { username: 'dash_alice', password: 'password123', nickname: '看板A' },
    });
    expect(registerA.status).toBe(201);

    const saveProfile = await request(jarA, '/api/candidate', {
      method: 'PUT',
      body: {
        name: '看板同学A',
        education: '本科',
        cohort: '2027 届',
        targetDirections: ['数据分析'],
        preferredCities: ['杭州'],
        skills: ['SQL'],
        experiences: [],
      },
    });
    expect(saveProfile.status).toBe(200);

    for (const jobId of A_JOB_IDS) {
      const created = await request(jarA, '/api/applications', { method: 'POST', body: { jobId } });
      expect(created.status).toBe(201);
    }

    catalogCalls.length = 0;
    const res = await request(jarA, '/api/dashboard/overview');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe('user_store');

    // 漏斗按本人两条投递计数
    expect(body.item.funnel.total).toBe(2);
    // 岗位集合只来自投递过的两个岗位，不是整份目录
    expect(body.item.scoreDistribution.jobScores).toHaveLength(2);
    expect(body.item.scoreDistribution.jobScores.map((row) => row.jobId).sort()).toEqual(
      [...A_JOB_IDS].sort(),
    );
    expect(body.item.scoreDistribution.jobScores.map((row) => row.title).sort()).toEqual(
      A_JOB_IDS.map((id) => TITLE_BY_JOB.get(id)).sort(),
    );
    // 匹配岗位数 = 投递岗位数（真实 MatchResult 已注入引擎）
    expect(body.item.scoreDistribution.matchedJobCount).toBe(2);
    expect(body.item.scoreDistribution.missingJobIds).toEqual([]);
    expect(
      body.item.scoreDistribution.jobScores.every((row) => typeof row.totalScore === 'number'),
    ).toBe(true);

    // 待办标题来自岗位快照，且带状态机给出的合法下一步
    expect(body.item.todos).toHaveLength(2);
    for (const todo of body.item.todos) {
      expect(todo.title).toBe(TITLE_BY_JOB.get(todo.jobId));
      expect(todo.status).toBe('待投递');
      expect(todo.nextStatuses.length).toBeGreaterThan(0);
    }
    // 能力缺口有真实明细维度
    expect(body.item.capabilityGaps.length).toBeGreaterThan(0);
    const gapDimensions = body.item.capabilityGaps.map((gap) => gap.dimension);
    expect(gapDimensions).toContain('d2Skill');
    expect(body.item.capabilityGaps.every((gap) => gap.occurrenceCount > 0)).toBe(true);

    // 只按投递岗位逐个取快照，绝不遍历整份目录
    expect(catalogCalls.every((jobId) => A_JOB_IDS.includes(jobId))).toBe(true);
    expect(catalogCalls.length).toBeLessThanOrEqual(2);
  });

  it('单岗匹配失败只降级该岗，其余岗位与漏斗不受影响', async () => {
    matchState.failJobId = 'JOB-T02';
    try {
      const res = await request(jarA, '/api/dashboard/overview');
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.item.funnel.total).toBe(2);
      expect(body.item.scoreDistribution.matchedJobCount).toBe(1);
      expect(body.item.scoreDistribution.missingJobIds).toEqual(['JOB-T02']);
      const failedRow = body.item.scoreDistribution.jobScores.find((row) => row.jobId === 'JOB-T02');
      expect(failedRow).toMatchObject({ available: false, totalScore: null });
      const okRow = body.item.scoreDistribution.jobScores.find((row) => row.jobId === 'JOB-T01');
      expect(okRow.available).toBe(true);
      // 待办标题仍可用岗位快照兜底，不因单岗失败变空
      expect(body.item.todos.every((todo) => typeof todo.title === 'string')).toBe(true);
    } finally {
      matchState.failJobId = null;
    }
  });

  it('A/B 完全隔离：B 看不到 A 的投递与匹配，档案为空降级 profile_incomplete', async () => {
    const registerB = await request(jarB, '/api/auth/register', {
      method: 'POST',
      body: { username: 'dash_bob', password: 'password123', nickname: '看板B' },
    });
    expect(registerB.status).toBe(201);

    const created = await request(jarB, '/api/applications', {
      method: 'POST',
      body: { jobId: 'JOB-T03', note: 'B 的投递' },
    });
    expect(created.status).toBe(201);

    const bobDashboard = await (await request(jarB, '/api/dashboard/overview')).json();
    expect(bobDashboard.item.funnel.total).toBe(1);
    expect(bobDashboard.item.scoreDistribution.jobScores.map((row) => row.jobId)).toEqual(['JOB-T03']);
    expect(bobDashboard.item.todos.map((todo) => todo.jobId)).toEqual(['JOB-T03']);
    expect(bobDashboard.item.todos[0].title).toBe(TITLE_BY_JOB.get('JOB-T03'));
    // B 没有档案：不报 500，按空态降级；不产生任何匹配分
    expect(bobDashboard.degradeReason).toBe('profile_incomplete');
    expect(bobDashboard.degraded).toBe(true);
    expect(bobDashboard.item.scoreDistribution.matchedJobCount).toBe(0);
    expect(bobDashboard.item.capabilityGaps).toEqual([]);

    // A 的仪表盘不因 B 的投递而多出岗位
    const aliceDashboard = await (await request(jarA, '/api/dashboard/overview')).json();
    expect(aliceDashboard.item.funnel.total).toBe(2);
    expect(aliceDashboard.item.scoreDistribution.jobScores.map((row) => row.jobId)).not.toContain(
      'JOB-T03',
    );
    expect(aliceDashboard.item.todos.map((todo) => todo.jobId)).not.toContain('JOB-T03');
  });

  it('退出后仪表盘与投递接口 401，账号数据不再可见', async () => {
    const logout = await request(jarA, '/api/auth/logout', { method: 'POST' });
    expect(logout.status).toBe(200);

    for (const url of ['/api/dashboard/overview', '/api/applications', '/api/candidate']) {
      const res = await request(jarA, url);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe('auth_required');
    }
    // B 仍是登录态，不受影响
    const bobApps = await request(jarB, '/api/applications');
    expect(bobApps.status).toBe(200);
    expect((await bobApps.json()).count).toBe(1);
  });
});
