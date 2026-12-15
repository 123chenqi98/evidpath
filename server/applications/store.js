// S5 投递记录内存 store：FunctionWeb 单进程无外部数据库，投递记录只做内存态，
// 进程重启即回到 seed.json 种子态；不引入 sqlite/redis，不写文件系统。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertTransition,
  isTerminalStatus,
  isValidStatus,
} from './statusMachine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SEED_FILE = path.resolve(__dirname, 'seed.json');

/**  store 业务错误：code 供路由层映射 HTTP 状态码 */
export class ApplicationStoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApplicationStoreError';
    this.code = code;
  }
}

/** 深拷贝：杜绝外部持有引用后绕过 store 直接改内存记录 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function parseIdSequence(id) {
  const match = /^APP-(\d+)$/.exec(String(id));
  return match ? Number(match[1]) : 0;
}

export function loadSeedRecords(file = DEFAULT_SEED_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

/**
 * 创建内存 store。
 * @param {object} opts
 * @param {Array}  opts.jobs          岗位集合（校验 unknown_job 用，可为聚合目录条目）
 * @param {Array}  [opts.seedRecords] 初始记录；S56 起运行时不再注入演示种子，缺省空列表
 * @param {string} opts.candidateId   新建记录固定归属的候选人 id
 * @param {() => string} [opts.now]   可注入时钟，测试用
 */
export function createApplicationStore({ jobs, seedRecords = [], candidateId, now = () => new Date().toISOString() }) {
  /** @type {Array} */
  let records = [];
  /** 单调递增的序号计数器，删除不回收、reset 时复位到种子最大序号 */
  let idCounter = 0;

  function loadSeed() {
    records = clone(seedRecords);
    idCounter = records.reduce((max, item) => Math.max(max, parseIdSequence(item.id)), 0);
  }

  loadSeed();

  function findJob(jobId) {
    return jobs.find((job) => job.id === jobId);
  }

  /** 全量记录，按 updatedAt 倒序；同时间保持插入顺序稳定 */
  function listApplications() {
    return clone(
      [...records].sort((a, b) => {
        if (a.updatedAt < b.updatedAt) return 1;
        if (a.updatedAt > b.updatedAt) return -1;
        return 0;
      }),
    );
  }

  /**
   * 新建投递。job 为路由层从聚合目录解析出的岗位快照：
   * 真实岗位不在内存种的 jobs 数组里，由调用方先查目录再传入，避免本模块持有目录。
   */
  function createApplication({ jobId, note, job }) {
    if (typeof jobId !== 'string' || jobId.length === 0) {
      throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 jobId');
    }
    if (!job && !findJob(jobId)) {
      throw new ApplicationStoreError('unknown_job', `未知岗位 jobId：${jobId}`);
    }
    const duplicate = records.find((item) => item.jobId === jobId && !isTerminalStatus(item.status));
    if (duplicate) {
      throw new ApplicationStoreError(
        'duplicate_active_application',
        `jobId ${jobId} 已存在非终态投递记录 ${duplicate.id}（当前态：${duplicate.status}）`,
      );
    }

    idCounter += 1;
    const timestamp = now();
    const record = {
      id: `APP-${String(idCounter).padStart(4, '0')}`,
      jobId,
      candidateId,
      status: '待投递',
      appliedAt: null,
      updatedAt: timestamp,
      note: typeof note === 'string' ? note : '',
    };
    records.push(record);
    return clone(record);
  }

  function patchApplication(id, { status, note }) {
    if (typeof status !== 'string' || status.length === 0) {
      throw new ApplicationStoreError('invalid_request_body', '缺少必填字段 status');
    }
    if (!isValidStatus(status)) {
      throw new ApplicationStoreError('unknown_status', `未知投递状态：${status}`);
    }
    const record = records.find((item) => item.id === id);
    if (!record) {
      throw new ApplicationStoreError('application_not_found', `投递记录不存在：${id}`);
    }

    // 状态机集中校验：非法流转抛 IllegalStatusTransitionError（路由映射 409）
    assertTransition(record.status, status);

    // 同一次流转只有一个事件时间：appliedAt 补写与 updatedAt 共用该时间戳
    const timestamp = now();
    if (status === '已投递' && record.appliedAt === null) {
      record.appliedAt = timestamp;
    }
    record.status = status;
    if (typeof note === 'string') {
      record.note = note;
    }
    record.updatedAt = timestamp;
    return clone(record);
  }

  function removeApplication(id) {
    const index = records.findIndex((item) => item.id === id);
    if (index === -1) {
      throw new ApplicationStoreError('application_not_found', `投递记录不存在：${id}`);
    }
    const [removed] = records.splice(index, 1);
    return clone(removed);
  }

  /** 无条件恢复种子态：幂等，连调两次结果 deep equal */
  function reset() {
    loadSeed();
    return { reset: true, applicationCount: records.length };
  }

  return {
    listApplications,
    createApplication,
    patchApplication,
    removeApplication,
    reset,
  };
}
