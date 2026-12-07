import { describe, expect, it } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { createApplicationStore, loadSeedRecords } from '../store.js';
import { IllegalStatusTransitionError } from '../statusMachine.js';

const seedRecords = loadSeedRecords();

/** 可控时钟：每次调用按分钟递增，peek() 预览下一戳但不消耗，保证 updatedAt 断言可复现 */
function createClock() {
  let tick = 0;
  const at = (n) => new Date(Date.UTC(2026, 11, 7, 1, n)).toISOString();
  const clock = () => {
    const stamp = at(tick);
    tick += 1;
    return stamp;
  };
  clock.peek = () => at(tick);
  return clock;
}

function createStore(now = createClock()) {
  return createApplicationStore({
    jobs,
    candidateId: candidate.id,
    seedRecords,
    now,
  });
}

describe('种子加载与列表排序', () => {
  it('启动即加载 3 条种子，按 updatedAt 倒序', () => {
    const store = createStore();
    const items = store.listApplications();
    expect(items).toHaveLength(3);
    expect(items.map((item) => item.id)).toEqual(['APP-0003', 'APP-0001', 'APP-0002']);
    const timestamps = items.map((item) => item.updatedAt);
    expect(timestamps).toEqual([...timestamps].sort().reverse());
  });

  it('listApplications 返回深拷贝，外部改动不污染内存态', () => {
    const store = createStore();
    const items = store.listApplications();
    items[0].status = 'Offer';
    items[0].note = '被外部篡改';
    const again = store.listApplications();
    expect(again.find((item) => item.id === items[0].id).status).not.toBe('Offer');
  });
});

describe('新建投递', () => {
  it('初始态固定待投递、appliedAt 为 null、id 按 APP-000x 延续种子序号', () => {
    const clock = createClock();
    const store = createStore(clock);
    const expectedTimestamp = clock.peek();
    const created = store.createApplication({ jobId: 'JOB-002' });
    expect(created).toMatchObject({
      id: 'APP-0004',
      jobId: 'JOB-002',
      candidateId: candidate.id,
      status: '待投递',
      appliedAt: null,
      note: '',
    });
    expect(created.updatedAt).toBe(expectedTimestamp);
    // 再建一条序号继续递增且不与既有 id 冲突
    const second = store.createApplication({ jobId: 'JOB-004', note: '稍后补简历版本' });
    expect(second.id).toBe('APP-0005');
    expect(second.note).toBe('稍后补简历版本');
  });

  it('缺 jobId 返回 invalid_request_body，未知 jobId 返回 unknown_job', () => {
    const store = createStore();
    expect(() => store.createApplication({})).toThrowError(
      expect.objectContaining({ code: 'invalid_request_body' }),
    );
    expect(() => store.createApplication({ jobId: 'JOB-999' })).toThrowError(
      expect.objectContaining({ code: 'unknown_job' }),
    );
  });

  it('同 jobId 存在非终态记录时 409 duplicate_active_application', () => {
    const store = createStore();
    // JOB-005 的 APP-0003 处于待投递（非终态）
    expect(() => store.createApplication({ jobId: 'JOB-005' })).toThrowError(
      expect.objectContaining({ code: 'duplicate_active_application' }),
    );
  });

  it('原记录进入终态后，同 jobId 允许再次新建', () => {
    const store = createStore();
    store.patchApplication('APP-0003', { status: '已关闭' });
    const recreated = store.createApplication({ jobId: 'JOB-005' });
    expect(recreated.id).toBe('APP-0004');
    expect(recreated.status).toBe('待投递');
  });
});

describe('状态流转与 appliedAt 补写', () => {
  it('待投递一路合法推进到 Offer，进入已投递时补写 appliedAt', () => {
    const clock = createClock();
    const store = createStore(clock);
    const created = store.createApplication({ jobId: 'JOB-002' });
    expect(created.appliedAt).toBeNull();

    const appliedAt = clock.peek();
    const applied = store.patchApplication(created.id, { status: '已投递' });
    expect(applied.status).toBe('已投递');
    expect(applied.appliedAt).toBe(appliedAt);
    expect(applied.updatedAt).toBe(appliedAt); // 同次流转共用一个事件时间

    const written = applied.appliedAt;
    const writtenExam = store.patchApplication(created.id, { status: '笔试' });
    expect(writtenExam.appliedAt).toBe(written); // 后续流转不覆盖首次投递时间

    const interview = store.patchApplication(created.id, { status: '面试中' });
    const offer = store.patchApplication(created.id, { status: 'Offer' });
    expect(interview.status).toBe('面试中');
    expect(offer.status).toBe('Offer');
  });

  it('笔试/面试中可转已拒绝，任意进行态可转已关闭', () => {
    const store = createStore();
    const rejected = store.patchApplication('APP-0002', { status: '已拒绝' });
    expect(rejected.status).toBe('已拒绝');
    const closed = store.patchApplication('APP-0001', { status: '已关闭' });
    expect(closed.status).toBe('已关闭');
  });

  it('非法流转抛 IllegalStatusTransitionError（code=illegal_status_transition）', () => {
    const store = createStore();
    // 待投递不能直接跳到 Offer
    try {
      store.patchApplication('APP-0003', { status: 'Offer' });
      throw new Error('应当抛错但未抛');
    } catch (err) {
      expect(err).toBeInstanceOf(IllegalStatusTransitionError);
      expect(err.code).toBe('illegal_status_transition');
    }
  });

  it('终态再推进被拒', () => {
    const store = createStore();
    const offer = store.patchApplication('APP-0001', { status: 'Offer' });
    expect(offer.status).toBe('Offer');
    expect(() => store.patchApplication('APP-0001', { status: '已关闭' })).toThrowError(
      expect.objectContaining({ code: 'illegal_status_transition' }),
    );
  });

  it('未知状态 / 缺 status / 不存在 id 的错误码正确', () => {
    const store = createStore();
    expect(() => store.patchApplication('APP-0001', {})).toThrowError(
      expect.objectContaining({ code: 'invalid_request_body' }),
    );
    expect(() => store.patchApplication('APP-0001', { status: '入职' })).toThrowError(
      expect.objectContaining({ code: 'unknown_status' }),
    );
    expect(() => store.patchApplication('APP-9999', { status: '已投递' })).toThrowError(
      expect.objectContaining({ code: 'application_not_found' }),
    );
  });

  it('note 缺省保持原值，传入字符串才覆盖', () => {
    const store = createStore();
    const before = store.listApplications().find((item) => item.id === 'APP-0001');
    const patched = store.patchApplication('APP-0001', { status: '已关闭' });
    expect(patched.note).toBe(before.note);
    const updated = store.patchApplication('APP-0002', { status: '已拒绝', note: '复盘后归档' });
    expect(updated.note).toBe('复盘后归档');
  });
});

describe('删除与一键重置', () => {
  it('删除单条返回被删记录，不存在返回 404 错误码', () => {
    const store = createStore();
    const removed = store.removeApplication('APP-0002');
    expect(removed.id).toBe('APP-0002');
    expect(store.listApplications()).toHaveLength(2);
    expect(() => store.removeApplication('APP-0002')).toThrowError(
      expect.objectContaining({ code: 'application_not_found' }),
    );
  });

  it('reset 恢复种子态且幂等：连调两次后列表 deep equal，计数器同步复位', () => {
    const store = createStore();
    store.createApplication({ jobId: 'JOB-002' }); // APP-0004
    store.removeApplication('APP-0001');
    expect(store.listApplications()).toHaveLength(3);

    const first = store.reset();
    expect(first).toEqual({ reset: true, applicationCount: 3 });
    const afterFirst = store.listApplications();

    const second = store.reset();
    expect(second).toEqual({ reset: true, applicationCount: 3 });
    expect(store.listApplications()).toEqual(afterFirst);

    // 与全新 store 的种子态完全一致
    const freshStore = createStore();
    expect(store.listApplications()).toEqual(freshStore.listApplications());

    // 计数器复位：重置后新建仍从 APP-0004 开始
    const recreated = store.createApplication({ jobId: 'JOB-002' });
    expect(recreated.id).toBe('APP-0004');
  });
});
