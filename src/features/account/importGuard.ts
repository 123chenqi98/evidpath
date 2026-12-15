// S54 迁移导入账号门禁：迁移循环里的每个 await 都可能跨越登录/退出/换号，
// 必须在开始捕获账号身份与 epoch，并在每次写入、每次循环前后校验，失配立即停止且不报成功。
// 纪律：本模块不读 DOM/fetch，纯函数 + 注入依赖，node 可测。
import { planApplicationRestore } from './accountModel';

export interface AuthContextSnapshot {
  user: { id: string } | null;
  epoch: number;
}

export interface ImportContext {
  userId: string | null;
  epoch: number;
}

export class ImportContextChangedError extends Error {
  constructor(message = '导入已停止：账号已切换或退出') {
    super(message);
    this.name = 'ImportContextChangedError';
  }
}

/** 在导入开始时捕获账号身份：未登录为 userId=null，仍保留 epoch 以拦截“导入中登录” */
export function captureImportContext(snapshot: AuthContextSnapshot): ImportContext {
  return {
    userId: snapshot.user?.id ?? null,
    epoch: snapshot.epoch,
  };
}

/** 任一维度变化即失配：换号、退出、登录（本机→账号）都算 */
export function isImportContextCurrent(snapshot: AuthContextSnapshot, expected: ImportContext): boolean {
  return (snapshot.user?.id ?? null) === expected.userId && snapshot.epoch === expected.epoch;
}

export interface RestoreApplicationsInput {
  applications: readonly { jobId?: unknown; note?: unknown }[];
  fetchCurrent: () => Promise<{ items: readonly { jobId?: unknown }[] }>;
  create: (jobId: string, note?: string) => Promise<unknown>;
  isCurrent: () => boolean;
}

export interface RestoreApplicationsResult {
  restored: number;
  skipped: number;
  failed: number;
}

/**
 * 带账号门禁的投递恢复：
 * 1. 请求前若已失配立即停止；
 * 2. fetch 返回后再次校验，失配不进入循环；
 * 3. 每次 create 前校验，成功后再次校验；一旦失配立即抛错，绝不把旧导入写进新账号。
 */
export async function restoreApplicationsGuarded(
  input: RestoreApplicationsInput,
): Promise<RestoreApplicationsResult> {
  const { applications, fetchCurrent, create, isCurrent } = input;
  if (applications.length === 0) {
    return { restored: 0, skipped: 0, failed: 0 };
  }
  if (!isCurrent()) throw new ImportContextChangedError();

  let current;
  try {
    current = await fetchCurrent();
  } catch {
    if (!isCurrent()) throw new ImportContextChangedError();
    return { restored: 0, skipped: 0, failed: applications.length };
  }
  if (!isCurrent()) throw new ImportContextChangedError();

  const plan = planApplicationRestore(applications, current.items);
  const skipped = applications.length - plan.length;
  let restored = 0;
  let failed = 0;

  for (const item of plan) {
    if (!isCurrent()) throw new ImportContextChangedError();
    try {
      await create(item.jobId, item.note.length > 0 ? item.note : undefined);
    } catch {
      // create 失败也可能是账号已切换导致的服务端拒绝：先判门禁，再计失败
      if (!isCurrent()) throw new ImportContextChangedError();
      failed += 1;
      continue;
    }
    if (!isCurrent()) throw new ImportContextChangedError();
    restored += 1;
  }

  return { restored, skipped, failed };
}
