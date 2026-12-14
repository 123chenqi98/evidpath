// S54 SQLite 存储：用户/会话/档案/简历版本/个人投递的隔离与持久化。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openAuthDatabase } from '../database.js';
import { hashPassword } from '../password.js';
import { createUserStore, createBlankCandidate } from '../userStore.js';
import { createResumeStore, decodePdfBase64 } from '../resumeStore.js';
import { createUserApplicationStore } from '../applicationStore.js';

const PDF = Buffer.from('%PDF-1.4\n% evidpath test resume\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n', 'utf8');

function expectCode(fn, code) {
  try {
    fn();
  } catch (err) {
    expect(err?.code).toBe(code);
    return;
  }
  throw new Error(`期望抛出 ${code}，实际未抛错`);
}

describe('S54 SQLite 存储', () => {
  let dataDir;
  let db;
  let nowIso;
  let isoNow;

  beforeEach(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidpath-auth-store-'));
    nowIso = '2026-12-14T00:00:00.000Z';
    isoNow = () => nowIso;
    ({ db } = await openAuthDatabase({ dataDir }));
  });

  afterEach(() => {
    try {
      db?.close();
    } catch {
      // 已关闭时忽略
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  async function createUsers() {
    const store = createUserStore({ db, isoNow });
    const passwordRecord = await hashPassword('password123');
    const alice = store.createUser({
      id: `U-${'a'.repeat(32)}`,
      username: 'Alice_01',
      nickname: '小A',
      passwordRecord,
    });
    const bob = store.createUser({
      id: `U-${'b'.repeat(32)}`,
      username: 'bob_02',
      nickname: '小B',
      passwordRecord,
    });
    return { store, alice, bob, passwordRecord };
  }

  it('用户唯一、公开字段不含密码，登录记录可按用户名大小写不敏感查找', async () => {
    const { store, alice, passwordRecord } = await createUsers();
    expect(alice).toEqual({ id: alice.id, username: 'Alice_01', nickname: '小A' });
    const found = store.findByUsername('alice_01');
    expect(found.passwordRecord.hash).toBe(passwordRecord.hash);
    expect(found.passwordRecord.salt).toBe(passwordRecord.salt);
    expect(found).not.toHaveProperty('passwordHash');

    let duplicate;
    try {
      store.createUser({
        id: `U-${'c'.repeat(32)}`,
        username: 'ALICE_01',
        nickname: '冒名',
        passwordRecord,
      });
    } catch (err) {
      duplicate = err;
    }
    expect(duplicate?.code).toBe('username_taken');
    expect(duplicate?.status).toBe(409);
  });

  it('会话只存 token 哈希，过期后查找返回 null 并删除', async () => {
    const { store, alice } = await createUsers();
    store.createSession({
      id: 'S-1',
      userId: alice.id,
      tokenHash: 'hash-1',
      createdAt: '2026-12-14T00:00:00.000Z',
      expiresAt: '2026-12-20T00:00:00.000Z',
    });
    const hit = store.findSession('hash-1');
    expect(hit.user).toEqual(alice);
    expect(JSON.stringify(hit)).not.toContain('password');

    nowIso = '2026-12-21T00:00:00.000Z';
    expect(store.findSession('hash-1')).toBeNull();
    // 已经删除：再次在过期前时间点也查不到
    nowIso = '2026-12-14T00:00:00.000Z';
    expect(store.findSession('hash-1')).toBeNull();
  });

  it('新账号空白档案不含演示候选人李明；档案可写可读且按用户隔离', async () => {
    const { store, alice, bob } = await createUsers();
    expect(createBlankCandidate(alice.id)).toMatchObject({
      id: alice.id,
      name: '',
      skills: [],
      experiences: [],
      source: { isFictional: false },
    });

    store.writeProfile(alice.id, {
      ...createBlankCandidate(alice.id),
      name: 'Alice',
      skills: ['SQL'],
    });
    expect(store.readProfile(alice.id).candidate.name).toBe('Alice');
    expect(store.readProfile(bob.id).candidate).toBeNull();
    expect(store.readProfile(alice.id).candidate.name).not.toBe('李明');
  });

  it('简历版本：原件 BLOB、解析/编辑稿、默认版本唯一、跨用户 404', async () => {
    const { store: users, alice, bob } = await createUsers();
    const resumes = createResumeStore({ db, isoNow });
    const parsed = { basic: { name: 'Alice' }, skills: ['SQL'], experiences: [] };
    const edited = { version: 1, sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: 'Alice' }] };

    const first = resumes.createVersion({
      userId: alice.id,
      name: '第一版',
      originalFilename: 'alice.pdf',
      buffer: PDF,
      parsed,
      edited,
    });
    expect(first.isDefault).toBe(true);
    expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);

    const second = resumes.createVersion({
      userId: alice.id,
      name: '第二版',
      originalFilename: 'alice-v2.pdf',
      buffer: PDF,
      parsed,
      edited,
      isDefault: true,
    });
    expect(second.isDefault).toBe(true);

    const list = resumes.listVersions(alice.id);
    expect(list).toHaveLength(2);
    expect(list.find((item) => item.id === first.id).isDefault).toBe(false);
    expect(list[0]).not.toHaveProperty('parsed');
    expect(list[0]).not.toHaveProperty('edited');

    const detail = resumes.getVersion(alice.id, second.id);
    expect(detail.parsed.basic.name).toBe('Alice');
    expect(detail.edited.sections[0].body).toBe('Alice');
    expect(resumes.getDefault(alice.id).id).toBe(second.id);

    const original = resumes.getOriginal(alice.id, first.id);
    expect(Buffer.compare(original.buffer, PDF)).toBe(0);

    expectCode(() => resumes.getVersion(bob.id, first.id), 'resume_not_found');
    expectCode(() => resumes.getOriginal(bob.id, first.id), 'resume_not_found');
    expectCode(() => resumes.makeDefault(bob.id, first.id), 'resume_not_found');
    expect(users.findById(alice.id).id).toBe(alice.id);
  });

  it('PDF 校验：非 PDF 魔数拒绝，空内容拒绝', () => {
    expectCode(() => decodePdfBase64(Buffer.from('not a pdf').toString('base64')), 'invalid_resume_file');
    expectCode(() => decodePdfBase64(''), 'invalid_resume_file');
    expect(decodePdfBase64(PDF.toString('base64')).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('个人投递：按用户去重、快照岗位、状态机流转、跨用户修改/删除 404', async () => {
    const { store: users, alice, bob } = await createUsers();
    const apps = createUserApplicationStore({ db, isoNow });
    const snapshot = {
      title: '真实目录岗位标题',
      company: '某公司',
      city: '北京',
      applyUrl: 'https://example.com/apply',
      source: '27届网申汇总表',
    };

    const first = apps.createApplication({
      userId: alice.id,
      jobId: 'AJOB-real-1',
      jobSnapshot: snapshot,
      note: '外网投递',
      resumeVersion: { id: 'RV-0001', name: '默认版' },
    });
    expect(first.status).toBe('待投递');
    expect(first.resumeVersion).toEqual({ id: 'RV-0001', name: '默认版' });
    expect(first.job).toMatchObject({
      jobId: 'AJOB-real-1',
      title: snapshot.title,
      company: snapshot.company,
      applyUrl: snapshot.applyUrl,
    });

    expectCode(
      () => apps.createApplication({ userId: alice.id, jobId: 'AJOB-real-1', jobSnapshot: snapshot }),
      'duplicate_active_application',
    );

    const advanced = apps.patchApplication(alice.id, first.id, { status: '已投递' });
    expect(advanced.status).toBe('已投递');
    expect(advanced.appliedAt).toBe('2026-12-14T00:00:00.000Z');
    expectCode(
      () => apps.patchApplication(alice.id, first.id, { status: '面试中' }),
      'illegal_status_transition',
    );

    expect(apps.listApplications(bob.id)).toEqual([]);
    expectCode(
      () => apps.patchApplication(bob.id, first.id, { status: '已投递' }),
      'application_not_found',
    );
    expectCode(() => apps.removeApplication(bob.id, first.id), 'application_not_found');

    const bobApp = apps.createApplication({
      userId: bob.id,
      jobId: 'JOB-001',
      jobSnapshot: { title: '数据分析校招生' },
    });
    expect(bobApp.id).not.toBe(first.id);
    expect(apps.listApplications(alice.id)).toHaveLength(1);
    expect(apps.listApplications(bob.id)).toHaveLength(1);

    // 岗位下架模拟：store 只读数据库快照，不再依赖岗位目录
    expect(apps.listApplications(alice.id)[0].job.title).toBe(snapshot.title);
    expect(users.findById(bob.id).id).toBe(bob.id);
  });

  it('进程关闭后重开数据库：用户、档案、简历原件哈希与投递均保留', async () => {
    const { store: users, alice } = await createUsers();
    const resumes = createResumeStore({ db, isoNow });
    const apps = createUserApplicationStore({ db, isoNow });
    users.writeProfile(alice.id, { ...createBlankCandidate(alice.id), name: 'Alice' });
    const version = resumes.createVersion({
      userId: alice.id,
      name: '持久化版本',
      originalFilename: 'alice.pdf',
      buffer: PDF,
      parsed: { basic: { name: 'Alice' }, skills: [], experiences: [] },
      edited: { version: 1, sections: [{ id: 's1', kind: 'profile', title: '个人信息', body: 'Alice' }] },
    });
    apps.createApplication({
      userId: alice.id,
      jobId: 'JOB-001',
      jobSnapshot: { title: '数据分析校招生' },
    });

    db.close();
    const reopened = await openAuthDatabase({ dataDir });
    db = reopened.db;
    const users2 = createUserStore({ db, isoNow });
    const resumes2 = createResumeStore({ db, isoNow });
    const apps2 = createUserApplicationStore({ db, isoNow });

    expect(users2.findByUsername('alice_01').id).toBe(alice.id);
    expect(users2.readProfile(alice.id).candidate.name).toBe('Alice');
    const restored = resumes2.getOriginal(alice.id, version.id);
    expect(restored.buffer.equals(PDF)).toBe(true);
    expect(resumes2.listVersions(alice.id)[0].sha256).toBe(version.sha256);
    expect(apps2.listApplications(alice.id)[0].job.title).toBe('数据分析校招生');
  });
});
