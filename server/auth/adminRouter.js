import express from 'express';
import { APPLICATION_STATUSES } from '../applications/statusMachine.js';
import { loadNodeSqlite } from './database.js';
import { createAdminWorkbook } from './adminWorkbook.js';

const PAGE_SIZE = 30;
const EXPORT_LIMIT = 5000;
const columns = (entries) => entries.map(([key, label]) => ({ key, label }));
const accountColumns = [['username', '用户名']];
const types = new Map([
  ['users', {
    from: 'users u', date: 'u.created_at', id: 'u.id',
    select: `u.id, u.username, u.nickname, u.created_at,
      (SELECT count(*) FROM resume_versions r WHERE r.user_id = u.id) AS resumes,
      (SELECT count(*) FROM applications a WHERE a.user_id = u.id) AS applications`,
    columns: columns([...accountColumns, ['nickname', '昵称'], ['created_at', '注册时间'],
      ['resumes', '简历版本数'], ['applications', '投递记录数'], ['id', '用户 ID']]),
  }],
  ['resumes', {
    from: 'resume_versions r JOIN users u ON u.id = r.user_id', date: 'r.created_at', id: 'r.id',
    select: 'r.id, u.username, r.name, r.original_filename, r.file_size, r.is_default, r.created_at, r.updated_at',
    columns: columns([...accountColumns, ['name', '版本名'], ['original_filename', '原文件名'],
      ['file_size', '大小（字节）'], ['is_default', '默认版本'], ['created_at', '保存时间'],
      ['updated_at', '更新时间'], ['id', '版本 ID']]),
  }],
  ['applications', {
    from: 'applications a JOIN users u ON u.id = a.user_id', date: 'a.created_at', id: 'a.id',
    select: `a.id, u.username, a.job_company, a.job_title, a.job_city, a.status, a.created_at,
      a.applied_at, a.updated_at, a.resume_version_name, a.job_source`,
    columns: columns([...accountColumns, ['job_company', '公司'], ['job_title', '岗位'], ['job_city', '城市'],
      ['status', '状态'], ['created_at', '记录时间'], ['applied_at', '实际投递时间'],
      ['updated_at', '更新时间'], ['resume_version_name', '关联简历'], ['job_source', '岗位来源'], ['id', '记录 ID']]),
  }],
]);

class InvalidFilter extends Error {}

function value(query, key, max = 120) {
  const entry = query[key] ?? '';
  if (typeof entry !== 'string' || entry.length > max) throw new InvalidFilter('筛选条件格式不正确');
  return entry.trim();
}

function dateBoundary(raw, nextDay = false) {
  const day = new Date(raw + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== raw) {
    throw new InvalidFilter('日期格式不正确');
  }
  return new Date(day.getTime() - 8 * 3600000 + (nextDay ? 86400000 : 0)).toISOString();
}

function queryRows(db, kind, spec, query, exporting) {
  const username = value(query, 'username');
  const company = kind === 'applications' ? value(query, 'company') : '';
  const status = kind === 'applications' ? value(query, 'status') : '';
  const start = value(query, 'start', 10);
  const end = value(query, 'end', 10);
  const rawPage = exporting ? '1' : value(query, 'page', 6) || '1';
  if (!/^[1-9]\d{0,5}$/.test(rawPage)) throw new InvalidFilter('页码格式不正确');
  const page = Number(rawPage);
  const where = [];
  const params = [];
  if (username) {
    where.push('instr(u.username_lower, ?) > 0');
    params.push(username.toLowerCase());
  }
  if (company) {
    where.push('instr(lower(a.job_company), ?) > 0');
    params.push(company.toLowerCase());
  }
  if (status) {
    if (!APPLICATION_STATUSES.includes(status)) throw new InvalidFilter('投递状态无效');
    where.push('a.status = ?');
    params.push(status);
  }
  if (start && end && start > end) throw new InvalidFilter('起始日期不能晚于结束日期');
  if (start) {
    where.push(spec.date + ' >= ?');
    params.push(dateBoundary(start));
  }
  if (end) {
    where.push(spec.date + ' < ?');
    params.push(dateBoundary(end, true));
  }
  const from = 'FROM ' + spec.from + (where.length ? ' WHERE ' + where.join(' AND ') : '');
  const total = db.prepare('SELECT count(*) AS total ' + from).get(...params).total;
  if (exporting && total > EXPORT_LIMIT) throw new InvalidFilter('超过 5000 条，请缩小筛选范围后导出');
  const offset = exporting ? 0 : (page - 1) * PAGE_SIZE;
  // Applications and resume IDs can repeat across accounts, so add user ID for stable ordering.
  const items = db.prepare(`SELECT ${spec.select} ${from}
    ORDER BY ${spec.date} DESC, ${spec.id} DESC, u.id DESC LIMIT ? OFFSET ?`)
    .all(...params, exporting ? EXPORT_LIMIT : PAGE_SIZE, offset);
  return { columns: spec.columns, items, total, page, pageSize: PAGE_SIZE };
}

const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' });

function cellValue(key, value) {
  if (key === 'is_default') return value ? '是' : '否';
  if (key.endsWith('_at') && typeof value === 'string') {
    const date = new Date(value);
    if (Number.isFinite(date.getTime())) return dateFormat.format(date);
  }
  return value ?? '';
}

export async function createAdminRouter({ auth, adminIds }) {
  const router = express.Router();
  const allowed = new Set(String(adminIds ?? '').split(',').map(id => id.trim()).filter(id => /^U-[a-f0-9]{32}$/.test(id)));
  const db = allowed.size ? new (await loadNodeSqlite()).DatabaseSync(auth.dbPath, { readOnly: true }) : null;
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  });
  router.use(auth.requireUser, (req, res, next) => {
    if (!db || !allowed.has(req.auth.user.id)) {
      return res.status(403).json({ error: { code: 'admin_required', message: '此账号没有管理后台权限' } });
    }
    return next();
  });

  router.get('/overview', (_req, res) => {
    const counts = db.prepare(`SELECT (SELECT count(*) FROM users) AS users,
      (SELECT count(*) FROM resume_versions) AS resumes,
      (SELECT count(*) FROM applications) AS applications`).get();
    res.json({ counts, statuses: APPLICATION_STATUSES });
  });

  const list = (exporting) => (req, res, next) => {
    const { kind } = req.params;
    const spec = types.get(kind);
    if (!spec) return res.status(404).json({ error: { code: 'unknown_dataset', message: '数据表不存在' } });
    try {
      const result = queryRows(db, kind, spec, req.query, exporting);
      if (!exporting) return res.json(result);
      const rows = [
        spec.columns.map(({ label }) => label),
        ...result.items.map(item => spec.columns.map(({ key }) => cellValue(key, item[key]))),
      ];
      res.attachment(`evidpath-${kind}.xlsx`).send(createAdminWorkbook(rows));
    } catch (err) {
      if (err instanceof InvalidFilter) return res.status(400).json({ error: { code: 'invalid_filter', message: err.message } });
      next(err);
    }
  };
  router.get('/:kind/export', list(true));
  router.get('/:kind', list(false));
  return router;
}
