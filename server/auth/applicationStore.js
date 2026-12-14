// S54 个人投递记录：按 user_id 隔离的 SQLite store，复用既有七态状态机。
// 纪律：
// 1. 每条读写 SQL 都带 user_id；跨用户猜 id 一律 application_not_found（404）；
// 2. 创建时快照岗位标题/公司/城市/投递入口与默认简历版本，岗位下架后记录仍可读；
// 3. 去重按用户：同一用户同一岗位仅允许一条非终态记录；
// 4. 绝不把真实岗位说成「本站已代投」——状态仍从「待投递」开始，投递入口原样保存。
import { ApplicationStoreError } from '../applications/store.js';
import { assertTransition, isTerminalStatus, isValidStatus, TERMINAL_STATUSES } from '../applications/statusMachine.js';
import { withTransaction } from './database.js';

function parseSequence(id) {
  const match = /^APP-(\d+)$/.exec(String(id));
  return match ? Number(match[1]) : 0;
}

function toView(row) {
  return {
    id: row.id,
    jobId: row.job_id,
    candidateId: row.user_id,
    status: row.status,
    appliedAt: row.applied_at,
    updatedAt: row.updated_at,
    note: row.note,
    job: {
      jobId: row.job_id,
      title: row.job_title,
      city: row.job_city,
      company: row.job_company,
      applyUrl: row.job_apply_url,
      source: row.job_source,
    },
    resumeVersion:
      row.resume_version_id !== null
        ? { id: row.resume_version_id, name: row.resume_version_name ?? '' }
        : null,
  };
}

const TERMINAL_PLACEHOLDERS = TERMINAL_STATUSES.map(() => '?').join(', ');

/**
 * @param {object} opts
 * @param {import('node:sqlite').DatabaseSync} opts.db
 * @param {() => string} opts.isoNow
 */
export function createUserApplicationStore({ db, isoNow }) {
  const selectAll = db.prepare(`
    SELECT * FROM applications WHERE user_id = ? ORDER BY updated_at DESC, id DESC
  `);
  const selectOne = db.prepare('SELECT * FROM applications WHERE user_id = ? AND id = ?');
  const selectMax = db.prepare(`
    SELECT MAX(CAST(SUBSTR(id, 5) AS INTEGER)) AS maxSeq FROM applications WHERE id LIKE 'APP-%'
  `);
  const selectDuplicate = db.prepare(`
    SELECT id, status FROM applications
    WHERE user_id = ? AND job_id = ? AND status NOT IN (${TERMINAL_PLACEHOLDERS})
  `);
  const insert = db.prepare(`
    INSERT INTO applications (id, user_id, job_id, job_title, job_company, job_city, job_apply_url,
                              job_source, status, note, applied_at, created_at, updated_at,
                              resume_version_id, resume_version_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const update = db.prepare(`
    UPDATE applications SET status = ?, note = ?, applied_at = ?, updated_at = ?
    WHERE user_id = ? AND id = ?
  `);
  const remove = db.prepare('DELETE FROM applications WHERE user_id = ? AND id = ?');
  const countAll = db.prepare('SELECT COUNT(*) AS count FROM applications WHERE user_id = ?');

  function nextId() {
    const row = selectMax.get();
    const fromRows = (row?.maxSeq ?? 0) + 1;
    return `APP-${String(Math.max(fromRows, 1)).padStart(4, '0')}`;
  }

  function listApplications(userId) {
    return selectAll.all(userId).map(toView);
  }

  function findOwned(userId, id) {
    const row = selectOne.get(userId, id);
    if (!row) throw new ApplicationStoreError('application_not_found', `投递记录不存在：${id}`);
    return row;
  }

  /**
   * @param {object} input
   * @param {string} input.userId
   * @param {string} input.jobId
   * @param {object} input.jobSnapshot {title, company, city, applyUrl, source}
   * @param {string} [input.note]
   * @param {{id:string,name:string}|null} [input.resumeVersion]
   */
  function createApplication({ userId, jobId, jobSnapshot, note, resumeVersion = null }) {
    if (typeof jobId !== 'string' || jobId.length === 0) {
      throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 jobId');
    }
    return withTransaction(db, () => {
      const duplicate = selectDuplicate.get(userId, jobId, ...TERMINAL_STATUSES);
      if (duplicate) {
        throw new ApplicationStoreError(
          'duplicate_active_application',
          `岗位 ${jobId} 已存在非终态投递记录 ${duplicate.id}（当前态：${duplicate.status}）`,
        );
      }
      const id = nextId();
      const timestamp = isoNow();
      insert.run(
        id,
        userId,
        jobId,
        jobSnapshot?.title ?? null,
        jobSnapshot?.company ?? null,
        jobSnapshot?.city ?? null,
        jobSnapshot?.applyUrl ?? null,
        jobSnapshot?.source ?? null,
        '待投递',
        typeof note === 'string' ? note.slice(0, 2000) : '',
        null,
        timestamp,
        timestamp,
        resumeVersion?.id ?? null,
        resumeVersion?.name ?? null,
      );
      return toView(selectOne.get(userId, id));
    });
  }

  function patchApplication(userId, id, { status, note }) {
    if (typeof status !== 'string' || status.length === 0) {
      throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 status');
    }
    if (!isValidStatus(status)) {
      throw new ApplicationStoreError('unknown_status', `未知投递状态：${status}`);
    }
    const row = findOwned(userId, id);
    assertTransition(row.status, status);

    const timestamp = isoNow();
    const appliedAt = status === '已投递' && row.applied_at === null ? timestamp : row.applied_at;
    const nextNote = typeof note === 'string' ? note.slice(0, 2000) : row.note;
    update.run(status, nextNote, appliedAt, timestamp, userId, id);
    return toView(selectOne.get(userId, id));
  }

  function removeApplication(userId, id) {
    findOwned(userId, id);
    remove.run(userId, id);
    return { id };
  }

  function count(userId) {
    return countAll.get(userId)?.count ?? 0;
  }

  /** 终态集合由状态机唯一来源导出，store 自身不声明第二份 */
  function isTerminal(status) {
    return isTerminalStatus(status);
  }

  return {
    listApplications,
    createApplication,
    patchApplication,
    removeApplication,
    count,
    isTerminal,
    parseSequence,
  };
}
