// S43 迁移码编解码测试：node 环境，纯函数直测，不碰 DOM / fetch / localStorage。
// 口径：码里只允许出现业务数据（档案 / 投递 / 通知 / 偏好），任何 Key 内容都不许出现。
import { describe, expect, it } from 'vitest';
import {
  MIGRATION_CODE_PREFIX,
  MIGRATION_PAYLOAD_VERSION,
  buildMigrationPayload,
  decodeMigrationCode,
  encodeMigrationCode,
  fromBase64Url,
  isMigrationPayload,
  toBase64Url,
} from '../migrationCode';
import { readLocalData } from '../accountModel';
import { createMemoryAccountStorage } from '../accountStorage';
import {
  PROFILE_ENVELOPE_VERSION,
  PROFILE_STORAGE_KEY,
  serializeProfile,
} from '@/features/profile/profileStore';
import { NOTIFICATION_STORAGE_KEYS } from '@/features/notifications/notificationStore';
import { ONBOARDING_STORAGE_KEYS } from '@/features/onboarding/onboardingStore';
import { ASSISTANT_MODEL_STORAGE_KEY } from '@/features/assistant/modelSettings';

const MODEL_SECRET = 'sk-test-SECRET-must-not-leak';
const CREATED_AT = '2026-12-12T09:30:00.000Z';

function createCandidate(overrides = {}) {
  return {
    id: 'CAND-TEST',
    name: '李明',
    targetDirections: ['数据分析'],
    preferredCities: ['杭州'],
    education: '本科',
    cohort: '2027 届',
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '实习',
        name: '杭州云帆零售科技（虚构）',
        role: '数据分析实习生',
        period: '2026.06–2026.09',
        description: '负责连锁门店经营日报与经营看板搭建。',
        metrics: ['日报取数从 4 小时压缩至 20 分钟'],
      },
    ],
    source: { isFictional: true, label: '虚构候选人档案种子' },
    ...overrides,
  };
}

function createStorage(overrides = {}) {
  return createMemoryAccountStorage({
    [PROFILE_STORAGE_KEY]: serializeProfile({
      version: PROFILE_ENVELOPE_VERSION,
      savedAt: '2026-12-10T08:30:00.000Z',
      candidate: createCandidate(),
    }),
    [NOTIFICATION_STORAGE_KEYS.read]: JSON.stringify(['deadline:JOB-0001']),
    [NOTIFICATION_STORAGE_KEYS.subscriptions]: JSON.stringify([
      { id: 'sub:杭州|数据分析|2026-12-11', city: '杭州', direction: '数据分析', createdAt: '2026-12-11T00:00:00.000Z' },
    ]),
    [NOTIFICATION_STORAGE_KEYS.statuses]: JSON.stringify({ 'APP-0001': '已投递' }),
    [ONBOARDING_STORAGE_KEYS.seen]: '1',
    [ONBOARDING_STORAGE_KEYS.steps]: JSON.stringify({ s1_resume: true, s2_evidence: false }),
    ...overrides,
  });
}

const APPLICATIONS = [
  { jobId: 'JOB-0001', note: '已投递官网', status: '已投递' },
  { jobId: ' JOB-0002 ', note: '', status: '待投递' },
  { jobId: 'JOB-0001', note: '重复岗位', status: '面试中' },
  { jobId: '', note: '无岗位' },
];

function createPayload(overrides = {}) {
  return buildMigrationPayload({
    snapshot: readLocalData(createStorage()),
    applications: APPLICATIONS,
    createdAt: CREATED_AT,
    ...overrides,
  });
}

describe('buildMigrationPayload 载荷组装', () => {
  it('版本与创建时间来自调用方注入，档案原样带出', () => {
    const payload = createPayload();

    expect(payload.version).toBe(MIGRATION_PAYLOAD_VERSION);
    expect(payload.createdAt).toBe(CREATED_AT);
    expect(payload.profile?.name).toBe('李明');
  });

  it('投递按岗位去重、空岗位剔除、备注保留真实值', () => {
    const payload = createPayload();

    expect(payload.applications).toEqual([
      { jobId: 'JOB-0001', note: '已投递官网', status: '已投递' },
      { jobId: 'JOB-0002', note: '', status: '待投递' },
    ]);
  });

  it('通知与偏好按真实快照拷贝，不改原对象', () => {
    const snapshot = readLocalData(createStorage());
    const payload = buildMigrationPayload({
      snapshot,
      applications: [],
      createdAt: CREATED_AT,
    });

    expect(payload.notifications.readIds).toEqual(['deadline:JOB-0001']);
    expect(payload.notifications.statuses).toEqual({ 'APP-0001': '已投递' });
    expect(payload.preferences.onboardingSeen).toBe(true);
    expect(payload.preferences.onboardingSteps.s1_resume).toBe(true);

    payload.notifications.readIds.push('tampered');
    expect(snapshot.notifications.readIds).toEqual(['deadline:JOB-0001']);
  });

  it('投递入参非数组时安全降级为空数组', () => {
    const payload = createPayload({ applications: undefined });

    expect(payload.applications).toEqual([]);
  });
});

describe('base64url 编解码', () => {
  it('中文文本往返一致', () => {
    const text = '循岗 EvidPath · 李明 · 数据分析';

    expect(fromBase64Url(toBase64Url(text))).toBe(text);
  });

  it('编码结果不含 + / = 三个需要转义的字符', () => {
    const code = toBase64Url('~~~~????>>>>');

    expect(code).not.toContain('+');
    expect(code).not.toContain('/');
    expect(code).not.toContain('=');
  });

  it('非法 base64 返回 null 而不是抛错', () => {
    expect(fromBase64Url('!!!!')).toBeNull();
  });
});

describe('encode / decode 往返', () => {
  it('码面为 EVIDPATH1.<校验位>.<正文> 三段', () => {
    const code = encodeMigrationCode(createPayload());
    const parts = code.split('.');

    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe(MIGRATION_CODE_PREFIX);
    expect(parts[1]).toMatch(/^[0-9a-f]{8}$/);
    expect(parts[2].length).toBeGreaterThan(20);
  });

  it('同一载荷解码后与原文完全一致', () => {
    const payload = createPayload();
    const decoded = decodeMigrationCode(encodeMigrationCode(payload));

    expect(decoded.ok).toBe(true);
    expect(decoded.payload).toEqual(payload);
  });

  it('粘贴带换行与空格时仍能解码（聊天工具折行容错）', () => {
    const code = encodeMigrationCode(createPayload());
    const wrapped = `  ${code.slice(0, 30)}\n${code.slice(30)}  `;

    const decoded = decodeMigrationCode(wrapped);

    expect(decoded.ok).toBe(true);
    expect(decoded.payload.profile?.name).toBe('李明');
  });
});

describe('decode 失败原因可区分', () => {
  it('空串或纯空白判为 empty', () => {
    expect(decodeMigrationCode('')).toEqual({ ok: false, reason: 'empty' });
    expect(decodeMigrationCode('   \n\t ')).toEqual({ ok: false, reason: 'empty' });
  });

  it('前缀不符或段数不对判为 format', () => {
    expect(decodeMigrationCode('NOTACODE.12345678.abcdef')).toEqual({
      ok: false,
      reason: 'format',
    });
    expect(decodeMigrationCode(`${MIGRATION_CODE_PREFIX}.12345678`)).toEqual({
      ok: false,
      reason: 'format',
    });
  });

  it('正文被改字后判为 checksum，脏数据不会进入本机', () => {
    const code = encodeMigrationCode(createPayload());
    const last = code.slice(-1);
    const tampered = `${code.slice(0, -1)}${last === 'a' ? 'b' : 'a'}`;

    expect(decodeMigrationCode(tampered)).toEqual({ ok: false, reason: 'checksum' });
  });

  it('版本不一致判为 payload（不猜字段直接拒绝）', () => {
    const payload = { ...createPayload(), version: 99 };
    const decoded = decodeMigrationCode(encodeMigrationCode(payload));

    expect(decoded).toEqual({ ok: false, reason: 'payload' });
  });

  it('投递字段残缺判为 payload', () => {
    const payload = createPayload();
    payload.applications = [{ jobId: 'JOB-0001', note: '缺 status' }];

    expect(decodeMigrationCode(encodeMigrationCode(payload))).toEqual({
      ok: false,
      reason: 'payload',
    });
  });
});

describe('isMigrationPayload 结构守卫', () => {
  it('自身生成的载荷通过校验', () => {
    expect(isMigrationPayload(createPayload())).toBe(true);
  });

  it('非对象 / 档案残缺 / 偏好字段类型错误一律 false', () => {
    expect(isMigrationPayload(null)).toBe(false);
    expect(isMigrationPayload('payload')).toBe(false);

    const brokenProfile = { ...createPayload(), profile: { id: 'CAND-TEST' } };
    expect(isMigrationPayload(brokenProfile)).toBe(false);

    const brokenPreferences = {
      ...createPayload(),
      preferences: { ...createPayload().preferences, onboardingSeen: 'yes' },
    };
    expect(isMigrationPayload(brokenPreferences)).toBe(false);

    const brokenNotifications = { ...createPayload(), notifications: { readIds: 'nope' } };
    expect(isMigrationPayload(brokenNotifications)).toBe(false);
  });

  it('profile 为 null（本机无档案）是合法载荷', () => {
    const payload = buildMigrationPayload({
      snapshot: readLocalData(createMemoryAccountStorage()),
      applications: [],
      createdAt: CREATED_AT,
    });

    expect(payload.profile).toBeNull();
    expect(isMigrationPayload(payload)).toBe(true);
  });
});

describe('迁移码不含任何密钥', () => {
  it('本机存在助手模型 Key 时，载荷与码面都不出现 Key 内容', () => {
    const storage = createStorage({
      [ASSISTANT_MODEL_STORAGE_KEY]: JSON.stringify({
        baseUrl: 'https://api.example.com/v1',
        apiKey: MODEL_SECRET,
        model: 'test-model',
      }),
    });

    const payload = buildMigrationPayload({
      snapshot: readLocalData(storage),
      applications: APPLICATIONS,
      createdAt: CREATED_AT,
    });
    const code = encodeMigrationCode(payload);

    expect(JSON.stringify(payload)).not.toContain(MODEL_SECRET);
    expect(code).not.toContain(MODEL_SECRET);
    // 码面是 base64url，连明文的 apiKey 字段名都不该出现
    expect(code).not.toContain('apiKey');
  });
});
