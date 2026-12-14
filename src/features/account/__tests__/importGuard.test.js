// S54 迁移导入账号门禁：fetch/create 前后失配必须立即停止，绝不写进新账号。
import { describe, expect, it } from 'vitest';
import {
  ImportContextChangedError,
  captureImportContext,
  isImportContextCurrent,
  restoreApplicationsGuarded,
} from '../importGuard';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('导入账号上下文', () => {
  it('capture 记录 userId 与 epoch；换号、退出、登录、epoch 变化都判失配', () => {
    const expected = captureImportContext({ user: { id: 'U-a' }, epoch: 3 });
    expect(expected).toEqual({ userId: 'U-a', epoch: 3 });
    expect(isImportContextCurrent({ user: { id: 'U-a' }, epoch: 3 }, expected)).toBe(true);
    expect(isImportContextCurrent({ user: { id: 'U-b' }, epoch: 3 }, expected)).toBe(false);
    expect(isImportContextCurrent({ user: null, epoch: 3 }, expected)).toBe(false);
    expect(isImportContextCurrent({ user: { id: 'U-a' }, epoch: 4 }, expected)).toBe(false);

    const guest = captureImportContext({ user: null, epoch: 0 });
    expect(isImportContextCurrent({ user: null, epoch: 0 }, guest)).toBe(true);
    expect(isImportContextCurrent({ user: { id: 'U-a' }, epoch: 1 }, guest)).toBe(false);
  });
});

describe('restoreApplicationsGuarded', () => {
  it('正常恢复：同岗位已存在跳过，其余逐条创建', async () => {
    const created = [];
    const result = await restoreApplicationsGuarded({
      applications: [
        { jobId: 'JOB-1', note: '一' },
        { jobId: 'JOB-2', note: '' },
        { jobId: 'JOB-2', note: '重复' },
      ],
      fetchCurrent: async () => ({ items: [{ jobId: 'JOB-2' }] }),
      create: async (jobId, note) => {
        created.push({ jobId, note });
      },
      isCurrent: () => true,
    });
    expect(result).toEqual({ restored: 1, skipped: 2, failed: 0 });
    expect(created).toEqual([{ jobId: 'JOB-1', note: '一' }]);
  });

  it('校验投递列表期间换号：fetch 返回后不再创建任何投递', async () => {
    const fetchDeferred = deferred();
    let createCalls = 0;
    let current = true;
    const promise = restoreApplicationsGuarded({
      applications: [{ jobId: 'JOB-1', note: '' }],
      fetchCurrent: () => fetchDeferred.promise,
      create: async () => {
        createCalls += 1;
      },
      isCurrent: () => current,
    });

    current = false;
    fetchDeferred.resolve({ items: [] });
    await expect(promise).rejects.toBeInstanceOf(ImportContextChangedError);
    expect(createCalls).toBe(0);
  });

  it('第一条创建期间换号：停止循环，后续投递不再写入', async () => {
    const createDeferred = deferred();
    let createCalls = 0;
    let current = true;
    const promise = restoreApplicationsGuarded({
      applications: [
        { jobId: 'JOB-1', note: '' },
        { jobId: 'JOB-2', note: '' },
      ],
      fetchCurrent: async () => ({ items: [] }),
      create: async () => {
        createCalls += 1;
        return createDeferred.promise;
      },
      isCurrent: () => current,
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(createCalls).toBe(1);

    current = false;
    createDeferred.resolve('ok');
    await expect(promise).rejects.toBeInstanceOf(ImportContextChangedError);
    expect(createCalls).toBe(1);
  });

  it('账号未变时的单条失败计入 failed 并继续；fetch 失败计全部失败', async () => {
    const result = await restoreApplicationsGuarded({
      applications: [{ jobId: 'JOB-1', note: '' }, { jobId: 'JOB-2', note: '' }],
      fetchCurrent: async () => ({ items: [] }),
      create: async (jobId) => {
        if (jobId === 'JOB-1') throw new Error('服务端拒绝');
      },
      isCurrent: () => true,
    });
    expect(result).toEqual({ restored: 1, skipped: 0, failed: 1 });

    const fetchFailed = await restoreApplicationsGuarded({
      applications: [{ jobId: 'JOB-1', note: '' }, { jobId: 'JOB-2', note: '' }],
      fetchCurrent: async () => {
        throw new Error('网络失败');
      },
      create: async () => undefined,
      isCurrent: () => true,
    });
    expect(fetchFailed).toEqual({ restored: 0, skipped: 0, failed: 2 });
  });

  it('create 抛错但账号已切换：按上下文失配停止，不混入 failed 后继续', async () => {
    let current = true;
    await expect(
      restoreApplicationsGuarded({
        applications: [{ jobId: 'JOB-1', note: '' }, { jobId: 'JOB-2', note: '' }],
        fetchCurrent: async () => ({ items: [] }),
        create: async () => {
          current = false;
          throw new Error('401');
        },
        isCurrent: () => current,
      }),
    ).rejects.toBeInstanceOf(ImportContextChangedError);
  });

  it('没有投递时不做网络请求', async () => {
    let fetched = 0;
    const result = await restoreApplicationsGuarded({
      applications: [],
      fetchCurrent: async () => {
        fetched += 1;
        return { items: [] };
      },
      create: async () => undefined,
      isCurrent: () => true,
    });
    expect(result).toEqual({ restored: 0, skipped: 0, failed: 0 });
    expect(fetched).toBe(0);
  });
});
