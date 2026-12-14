import express from 'express';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuthRuntime } from '../runtime.js';
import { createAdminRouter } from '../adminRouter.js';

describe('只读管理后台', () => {
  let dir, server, auth, base, admin, regular;
  const get = (route, user, options = {}) => fetch(base + route, {
    ...options,
    headers: user ? { Cookie: `evidpath_session=${user.token}` } : {},
  });

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'evidpath-admin-test-'));
    auth = await createAuthRuntime({ env: { EVIDPATH_AUTH_ENABLED: '1', EVIDPATH_DATA_DIR: dir } });
    admin = await auth.service.register({ username: 'data_owner', password: 'Fixture-only-123!', nickname: '数据管理员', ip: '127.0.0.1' });
    regular = await auth.service.register({ username: 'other_user', password: 'Fixture-only-123!', nickname: '=1+1<&', ip: '127.0.0.1' });
    const insert = auth.db.prepare(`INSERT INTO applications
      (id,user_id,job_id,job_company,job_title,status,created_at,updated_at,note)
      VALUES (?,?,?,?,?,'待投递',?,?,'不应返回的私人备注')`);
    for (let i = 0; i < 31; i++) {
      insert.run(`APP-${i}`, regular.user.id, 'job-a', '嘉禾科技', '数据分析', '2026-12-13T16:00:00.000Z', '2026-12-13T16:00:00.000Z');
    }
    insert.run('APP-X', admin.user.id, 'job-b', '海云科技', '工程师', '2026-12-14T16:00:00.000Z', '2026-12-14T16:00:00.000Z');
    const app = express();
    app.use('/api/admin', auth.attachSession, await createAdminRouter({ auth, adminIds: admin.user.id }));
    app.use('/disabled', auth.attachSession, await createAdminRouter({ auth, adminIds: admin.user.username }));
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    auth?.db.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('对所有查询和导出执行服务端管理员门禁，用户名不能授权', async () => {
    for (const route of ['/overview', '/users', '/resumes', '/applications', '/users/export']) {
      expect((await get('/api/admin' + route)).status).toBe(401);
      expect((await get('/api/admin' + route, regular)).status).toBe(403);
    }
    expect((await get('/disabled/overview', admin)).status).toBe(403);
    const response = await get('/api/admin/overview', admin);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await response.json()).counts).toEqual({ users: 2, resumes: 0, applications: 32 });
    expect((await get('/api/admin/users', admin, { method: 'DELETE' })).status).toBe(404);
  });

  it('组合筛选、北京时间日期边界与分页一致，列表不包含私人备注', async () => {
    const route = '/api/admin/applications?' + new URLSearchParams({
      username: 'OTHER', company: '嘉禾', status: '待投递', start: '2026-12-14', end: '2026-12-14', page: '2',
    });
    const response = await get(route, admin);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ total: 31, page: 2, pageSize: 30, items: [{ username: 'other_user', job_company: '嘉禾科技' }] });
    expect(result.items[0]).not.toHaveProperty('note');
    expect((await get('/api/admin/users?start=2026-02-30', admin)).status).toBe(400);
    expect((await get('/api/admin/users?username=a&username=b', admin)).status).toBe(400);
  });

  it('XLSX 只含命中记录，公式开头的数据以文本写入', async () => {
    const response = await get('/api/admin/users/export?username=other', admin);
    expect(response.headers.get('content-type')).toContain('spreadsheetml.sheet');
    expect(response.headers.get('content-disposition')).toContain('evidpath-users.xlsx');
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<c t="inlineStr"><is><t xml:space="preserve">=1+1&lt;&amp;</t>');
    expect(sheet).toContain('other_user');
    expect(sheet).not.toMatch(/data_owner|password|<f>/);
    expect(sheet.match(/<row /g)).toHaveLength(2);
  });
});
