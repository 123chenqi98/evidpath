// S43 本机数据清单 / 导出载荷 / 恢复计划纯逻辑测试：node 环境，存储全部注入，不碰真实 localStorage。
// 口径：导出内容必须真实来自既有 evidpath: 键；密钥类配置与未识别键的内容一律不导出。
import { describe, expect, it } from 'vitest';
import {
  LOCAL_DATA_KEYS,
  LOCAL_MODE_STATEMENT,
  SENSITIVE_STORAGE_KEYS,
  buildExportPayload,
  buildInventory,
  buildRestoreWrites,
  exportFileName,
  hasLocalData,
  planApplicationRestore,
  readLocalData,
  serializeExport,
  toExportApplication,
} from '../accountModel';
import { createMemoryAccountStorage } from '../accountStorage';
import {
  PROFILE_ENVELOPE_VERSION,
  PROFILE_STORAGE_KEY,
  serializeProfile,
} from '@/features/profile/profileStore';
import { NOTIFICATION_STORAGE_KEYS } from '@/features/notifications/notificationStore';
import { ONBOARDING_STORAGE_KEYS } from '@/features/onboarding/onboardingStore';
import { ASSISTANT_STORAGE_KEYS } from '@/features/assistant/assistantPrefs';
import { ASSISTANT_MODEL_STORAGE_KEY } from '@/features/assistant/modelSettings';

const MODEL_SECRET = 'sk-test-SECRET-must-not-leak';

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

function profileRaw(candidate = createCandidate()) {
  return serializeProfile({
    version: PROFILE_ENVELOPE_VERSION,
    savedAt: '2026-12-10T08:30:00.000Z',
    candidate,
  });
}

function createFullStorage(overrides = {}) {
  return createMemoryAccountStorage({
    [PROFILE_STORAGE_KEY]: profileRaw(),
    [NOTIFICATION_STORAGE_KEYS.read]: JSON.stringify(['deadline:JOB-0001', 'status:APP-0001']),
    [NOTIFICATION_STORAGE_KEYS.subscriptions]: JSON.stringify([
      { id: 'sub:杭州|数据分析|2026-12-11', city: '杭州', direction: '数据分析', createdAt: '2026-12-11T00:00:00.000Z' },
    ]),
    [NOTIFICATION_STORAGE_KEYS.statuses]: JSON.stringify({ 'APP-0001': '已投递' }),
    [ONBOARDING_STORAGE_KEYS.seen]: '1',
    [ONBOARDING_STORAGE_KEYS.steps]: JSON.stringify({
      s1_resume: true,
      s2_evidence: true,
      s3_cluster: false,
      s4_track: false,
    }),
    [ASSISTANT_STORAGE_KEYS.hintDismissed]: '1',
    ...overrides,
  });
}

describe('readLocalData 空状态', () => {
  it('无任何本机键时全部为空、清单键为空数组', () => {
    const snapshot = readLocalData(createMemoryAccountStorage());

    expect(snapshot.profile).toBeNull();
    expect(snapshot.notifications).toEqual({ readIds: [], subscriptions: [], statuses: {} });
    expect(snapshot.preferences.onboardingSeen).toBe(false);
    expect(snapshot.preferences.onboardingSteps.s1_resume).toBe(false);
    expect(snapshot.preferences.hintDismissed).toBe(false);
    expect(snapshot.preferences.firstOpenDone).toBe(false);
    expect(snapshot.presentKeys).toEqual([]);
    expect(snapshot.excludedKeys).toEqual([]);
    expect(snapshot.unknownKeys).toEqual([]);
  });

  it('hasLocalData 对空存储为 false', () => {
    expect(hasLocalData(readLocalData(createMemoryAccountStorage()))).toBe(false);
  });
});

describe('readLocalData 读取既有键', () => {
  it('逐键读回档案 / 通知 / 引导 / 助手偏好真实值', () => {
    const snapshot = readLocalData(createFullStorage());

    expect(snapshot.profile?.name).toBe('李明');
    expect(snapshot.notifications.readIds).toEqual(['deadline:JOB-0001', 'status:APP-0001']);
    expect(snapshot.notifications.subscriptions).toHaveLength(1);
    expect(snapshot.notifications.subscriptions[0].city).toBe('杭州');
    expect(snapshot.notifications.statuses).toEqual({ 'APP-0001': '已投递' });
    expect(snapshot.preferences.onboardingSeen).toBe(true);
    expect(snapshot.preferences.onboardingSteps.s1_resume).toBe(true);
    expect(snapshot.preferences.hintDismissed).toBe(true);
    expect(snapshot.preferences.firstOpenDone).toBe(false);
  });

  it('presentKeys 只收 evidpath: 前缀键，其它站点键不进入清单', () => {
    const storage = createFullStorage({
      'other-site:token': 'keep-me',
      'evidpath.jobPool.filter': '{"city":"杭州"}',
    });

    const snapshot = readLocalData(storage);

    expect(snapshot.presentKeys.every((key) => key.startsWith('evidpath:'))).toBe(true);
    expect(snapshot.presentKeys).not.toContain('other-site:token');
    expect(snapshot.presentKeys).not.toContain('evidpath.jobPool.filter');
  });

  it('既有键名与各模块导出的常量一致，不在本模块硬编码第二份', () => {
    expect(LOCAL_DATA_KEYS.profile).toBe(PROFILE_STORAGE_KEY);
    expect(LOCAL_DATA_KEYS.notificationsRead).toBe(NOTIFICATION_STORAGE_KEYS.read);
    expect(LOCAL_DATA_KEYS.notificationsSubscriptions).toBe(NOTIFICATION_STORAGE_KEYS.subscriptions);
    expect(LOCAL_DATA_KEYS.notificationsStatuses).toBe(NOTIFICATION_STORAGE_KEYS.statuses);
    expect(LOCAL_DATA_KEYS.onboardingSeen).toBe(ONBOARDING_STORAGE_KEYS.seen);
    expect(LOCAL_DATA_KEYS.onboardingSteps).toBe(ONBOARDING_STORAGE_KEYS.steps);
    expect(LOCAL_DATA_KEYS.assistantHintDismissed).toBe(ASSISTANT_STORAGE_KEYS.hintDismissed);
    expect(LOCAL_DATA_KEYS.assistantFirstOpenDone).toBe(ASSISTANT_STORAGE_KEYS.firstOpenDone);
  });

  it('坏 JSON / 脏信封一律安全降级为空，不抛错', () => {
    const storage = createMemoryAccountStorage({
      [PROFILE_STORAGE_KEY]: '{broken',
      [NOTIFICATION_STORAGE_KEYS.read]: 'null',
      [NOTIFICATION_STORAGE_KEYS.subscriptions]: '{"not":"array"}',
      [NOTIFICATION_STORAGE_KEYS.statuses]: '"plain-string"',
      [ONBOARDING_STORAGE_KEYS.steps]: '{oops',
      [ONBOARDING_STORAGE_KEYS.seen]: 'maybe',
    });

    const snapshot = readLocalData(storage);

    expect(snapshot.profile).toBeNull();
    expect(snapshot.notifications).toEqual({ readIds: [], subscriptions: [], statuses: {} });
    expect(snapshot.preferences.onboardingSeen).toBe(false);
    expect(snapshot.preferences.onboardingSteps.s1_resume).toBe(false);
  });

  it('仅存在通知键时 hasLocalData 为 true（本机确实有可清除数据）', () => {
    const storage = createMemoryAccountStorage({ [NOTIFICATION_STORAGE_KEYS.read]: '["n1"]' });

    expect(hasLocalData(readLocalData(storage))).toBe(true);
  });
});

describe('readLocalData 敏感键与未识别键', () => {
  it('助手模型 Key 所在键只进 excludedKeys，内容绝不进快照', () => {
    const storage = createFullStorage({
      [ASSISTANT_MODEL_STORAGE_KEY]: JSON.stringify({
        baseUrl: 'https://api.example.com/v1',
        apiKey: MODEL_SECRET,
        model: 'test-model',
      }),
    });

    const snapshot = readLocalData(storage);

    expect(SENSITIVE_STORAGE_KEYS).toContain(ASSISTANT_MODEL_STORAGE_KEY);
    expect(snapshot.excludedKeys).toEqual([ASSISTANT_MODEL_STORAGE_KEY]);
    expect(snapshot.unknownKeys).not.toContain(ASSISTANT_MODEL_STORAGE_KEY);
    expect(JSON.stringify(snapshot)).not.toContain(MODEL_SECRET);
  });

  it('未识别的 evidpath: 键只统计键名，内容不进入快照', () => {
    const storage = createFullStorage({
      'evidpath:future:v1:unknown': '{"note":"未来版本键"}',
    });

    const snapshot = readLocalData(storage);

    expect(snapshot.unknownKeys).toEqual(['evidpath:future:v1:unknown']);
    expect(JSON.stringify(snapshot)).not.toContain('未来版本键');
  });
});

describe('buildInventory 数据清单', () => {
  it('固定四行且顺序为 档案 / 投递 / 偏好 / 通知', () => {
    const rows = buildInventory(readLocalData(createFullStorage()), { count: 6, available: true });

    expect(rows.map((row) => row.key)).toEqual([
      'profile',
      'applications',
      'preferences',
      'notifications',
    ]);
    expect(rows.map((row) => row.label)).toEqual(['档案', '投递', '偏好', '通知']);
  });

  it('条数与本机真实命中一致：档案 1 份、投递 6 条、偏好 4 项、通知 4 条', () => {
    const rows = buildInventory(readLocalData(createFullStorage()), { count: 6, available: true });
    const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));

    expect(byKey.profile.count).toBe(1);
    expect(byKey.applications.count).toBe(6);
    // 引导已看过 1 + 完成 2 步 + 助手偏好 1 项
    expect(byKey.preferences.count).toBe(4);
    // 已读 2 + 订阅 1 + 状态基线 1
    expect(byKey.notifications.count).toBe(4);
  });

  it('投递行标注服务端内存，读不到时条数为 0 且提示不可用', () => {
    const rows = buildInventory(readLocalData(createFullStorage()), {
      count: 0,
      available: false,
    });
    const applications = rows.find((row) => row.key === 'applications');

    expect(applications.scope).toBe('server');
    expect(applications.count).toBe(0);
    expect(applications.detail).toContain('暂不可用');
  });

  it('空数据时四行条数全为 0', () => {
    const rows = buildInventory(readLocalData(createMemoryAccountStorage()), {
      count: 0,
      available: true,
    });

    expect(rows.every((row) => row.count === 0)).toBe(true);
  });
});

describe('toExportApplication 投递投影', () => {
  it('只取既有字段，岗位标题缺失时记 null，不补造字段', () => {
    const item = toExportApplication({
      id: 'APP-0001',
      jobId: 'JOB-0001',
      candidateId: 'CAND-TEST',
      status: '已投递',
      appliedAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      note: '已投递官网',
      job: { jobId: 'JOB-0001', title: '数据分析实习生', city: '杭州' },
    });

    expect(item).toEqual({
      id: 'APP-0001',
      jobId: 'JOB-0001',
      status: '已投递',
      note: '已投递官网',
      appliedAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      jobTitle: '数据分析实习生',
    });

    const noTitle = toExportApplication({
      id: 'APP-0002',
      jobId: 'JOB-0002',
      candidateId: 'CAND-TEST',
      status: '待投递',
      appliedAt: null,
      updatedAt: '2026-12-02T00:00:00.000Z',
      note: '',
      job: { jobId: 'JOB-0002', title: null, city: null },
    });

    expect(noTitle.jobTitle).toBeNull();
    expect(noTitle.appliedAt).toBeNull();
  });
});

describe('buildExportPayload 导出载荷', () => {
  const exportedAt = '2026-12-12T09:30:00.000Z';

  function build(overrides = {}) {
    const snapshot = readLocalData(createFullStorage(overrides));
    return buildExportPayload({
      snapshot,
      applications: {
        source: 'server_memory',
        count: 1,
        items: [
          {
            id: 'APP-0001',
            jobId: 'JOB-0001',
            status: '已投递',
            note: '',
            appliedAt: null,
            updatedAt: '2026-12-02T00:00:00.000Z',
            jobTitle: '数据分析实习生',
          },
        ],
      },
      exportedAt,
    });
  }

  it('信封字段固定：schema / version / mode / exportedAt / 本地模式声明', () => {
    const payload = build();

    expect(payload.schema).toBe('evidpath.local-data-export');
    expect(payload.version).toBe(1);
    expect(payload.mode).toBe('local-only');
    expect(payload.exportedAt).toBe(exportedAt);
    expect(payload.statement).toBe(LOCAL_MODE_STATEMENT);
    expect(payload.statement).toContain('保存在当前浏览器');
    expect(payload.statement).toContain('PDF 会发送到服务端解析');
    expect(payload.statement).toContain('服务重启或手动重置');
  });

  it('localKeys 与本机真实命中的键一致，不含其它站点键', () => {
    const payload = build({ 'other-site:token': 'keep-me' });

    expect(payload.localKeys).toContain(PROFILE_STORAGE_KEY);
    expect(payload.localKeys).toContain(NOTIFICATION_STORAGE_KEYS.read);
    expect(payload.localKeys).toContain(ONBOARDING_STORAGE_KEYS.steps);
    expect(payload.localKeys).not.toContain('other-site:token');
  });

  it('导出的业务数据与本地一致（档案姓名、通知条数、偏好布尔）', () => {
    const payload = build();

    expect(payload.local.profile?.name).toBe('李明');
    expect(payload.local.notifications.readIds).toHaveLength(2);
    expect(payload.local.notifications.statuses['APP-0001']).toBe('已投递');
    expect(payload.local.preferences.onboardingSeen).toBe(true);
    expect(payload.local.preferences.hintDismissed).toBe(true);
  });

  it('投递快照标注来源并携带真实条目数', () => {
    const payload = build();

    expect(payload.applications.source).toBe('server_memory');
    expect(payload.applications.count).toBe(1);
    expect(payload.applications.items[0].jobId).toBe('JOB-0001');
  });

  it('投递服务不可用时明确标注 unavailable，不伪造条目', () => {
    const snapshot = readLocalData(createFullStorage());
    const payload = buildExportPayload({
      snapshot,
      applications: { source: 'unavailable', count: 0, items: [] },
      exportedAt,
    });

    expect(payload.applications.source).toBe('unavailable');
    expect(payload.applications.count).toBe(0);
    expect(payload.applications.items).toEqual([]);
  });

  it('导出序列化后不含任何 Key 内容，敏感键只留键名', () => {
    const payload = build({
      [ASSISTANT_MODEL_STORAGE_KEY]: JSON.stringify({ apiKey: MODEL_SECRET }),
      'evidpath:future:v1:unknown': JSON.stringify({ token: MODEL_SECRET }),
    });

    const text = serializeExport(payload);

    expect(text).not.toContain(MODEL_SECRET);
    expect(payload.excludedKeys).toEqual([ASSISTANT_MODEL_STORAGE_KEY]);
    expect(payload.unknownKeys).toEqual(['evidpath:future:v1:unknown']);
  });
});

describe('exportFileName 与 serializeExport', () => {
  it('文件名含导出日期且以 .json 结尾', () => {
    expect(exportFileName('2026-12-12T09:30:00.000Z')).toBe('evidpath-my-data-2026-12-12.json');
  });

  it('日期不可解析时回落 unknown-date，不抛错', () => {
    expect(exportFileName('not-a-date')).toBe('evidpath-my-data-unknown-date.json');
    expect(exportFileName('')).toBe('evidpath-my-data-unknown-date.json');
  });

  it('两空格缩进可被 JSON.parse 还原', () => {
    const snapshot = readLocalData(createFullStorage());
    const payload = buildExportPayload({
      snapshot,
      applications: { source: 'unavailable', count: 0, items: [] },
      exportedAt: '2026-12-12T09:30:00.000Z',
    });

    const text = serializeExport(payload);

    expect(text).toContain('\n  "schema"');
    expect(JSON.parse(text)).toEqual(payload);
  });
});

describe('buildRestoreWrites 恢复写入计划', () => {
  it('只写通知与偏好键，档案键交给 profileStore 写入', () => {
    const writes = buildRestoreWrites(readLocalData(createFullStorage()));

    expect(writes.map((write) => write.key)).not.toContain(PROFILE_STORAGE_KEY);
    expect(writes.map((write) => write.key)).toEqual([
      NOTIFICATION_STORAGE_KEYS.read,
      NOTIFICATION_STORAGE_KEYS.subscriptions,
      NOTIFICATION_STORAGE_KEYS.statuses,
      ONBOARDING_STORAGE_KEYS.steps,
      ONBOARDING_STORAGE_KEYS.seen,
      ASSISTANT_STORAGE_KEYS.hintDismissed,
      ASSISTANT_STORAGE_KEYS.firstOpenDone,
    ]);
  });

  it('有数据的键写入 JSON/1，缺数据的键用 null 表示删除', () => {
    const writes = buildRestoreWrites(readLocalData(createFullStorage()));
    const valueOf = (key) => writes.find((write) => write.key === key)?.value;

    expect(JSON.parse(valueOf(NOTIFICATION_STORAGE_KEYS.read))).toEqual([
      'deadline:JOB-0001',
      'status:APP-0001',
    ]);
    expect(JSON.parse(valueOf(ONBOARDING_STORAGE_KEYS.steps)).s1_resume).toBe(true);
    expect(valueOf(ONBOARDING_STORAGE_KEYS.seen)).toBe('1');
    expect(valueOf(ASSISTANT_STORAGE_KEYS.hintDismissed)).toBe('1');
    expect(valueOf(ASSISTANT_STORAGE_KEYS.firstOpenDone)).toBeNull();
  });

  it('空快照写入计划全部为 null（导入即还原为「本机没有这些数据」）', () => {
    const writes = buildRestoreWrites(readLocalData(createMemoryAccountStorage()));

    expect(writes.every((write) => write.value === null)).toBe(true);
  });
});

describe('planApplicationRestore 投递恢复计划', () => {
  it('已有同岗位记录时跳过，避免服务端 409 重复投递', () => {
    const plan = planApplicationRestore(
      [
        { jobId: 'JOB-0001', note: '已投递官网' },
        { jobId: 'JOB-0002', note: '' },
      ],
      [{ jobId: 'JOB-0001' }],
    );

    expect(plan).toEqual([{ jobId: 'JOB-0002', note: '' }]);
  });

  it('同批次重复岗位、空 jobId、非字符串备注全部安全处理', () => {
    const plan = planApplicationRestore(
      [
        { jobId: ' JOB-0003 ', note: '  内推  ' },
        { jobId: 'JOB-0003', note: '重复' },
        { jobId: '', note: 'x' },
        { note: '缺 jobId' },
        { jobId: 'JOB-0004', note: 42 },
      ],
      [],
    );

    expect(plan).toEqual([
      { jobId: 'JOB-0003', note: '内推' },
      { jobId: 'JOB-0004', note: '' },
    ]);
  });

  it('空输入返回空计划', () => {
    expect(planApplicationRestore([], [])).toEqual([]);
    expect(planApplicationRestore([], [{ jobId: 'JOB-0001' }])).toEqual([]);
  });
});
