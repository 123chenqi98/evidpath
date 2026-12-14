// S54 简历版本：原 PDF 以 BLOB 存 SQLite，解析结果与编辑稿同时关联该版本。
// 纪律：
// 1. 下载/读取/改名/设默认全部带 user_id 条件；跨用户猜 id 一律 404；
// 2. BLOB 默认上限 5MB，入库前校验 %PDF- 魔数与 sha256；
// 3. 每个用户最多一个默认版本，切换在事务内先清零再置一。
import { createHash } from 'node:crypto';
import { AuthError } from './errors.js';
import { withTransaction } from './database.js';

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

function parseJson(raw, fallback) {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** 编辑稿结构校验：只接受数组 sections，每项四个字符串字段；坏数据拒绝入库 */
export function validateEditedPayload(edited) {
  if (!edited || typeof edited !== 'object' || Array.isArray(edited)) {
    throw new AuthError('invalid_resume_edited', '编辑稿必须为对象');
  }
  if (!Array.isArray(edited.sections) || edited.sections.length > 200) {
    throw new AuthError('invalid_resume_edited', '编辑稿 sections 必须为数组且不超过 200 项');
  }
  const sections = edited.sections.map((section, index) => {
    if (!section || typeof section !== 'object' || Array.isArray(section)) {
      throw new AuthError('invalid_resume_edited', `第 ${index + 1} 个编辑板块结构非法`);
    }
    for (const field of ['id', 'kind', 'title', 'body']) {
      if (typeof section[field] !== 'string') {
        throw new AuthError('invalid_resume_edited', `第 ${index + 1} 个板块字段 ${field} 必须为字符串`);
      }
    }
    return {
      id: section.id.slice(0, 120),
      kind: section.kind.slice(0, 60),
      title: section.title.slice(0, 200),
      body: section.body.slice(0, 100_000),
    };
  });
  return { version: 1, sections };
}

/** 解析结果最小结构校验：与 buildCandidateFromParsed 的前置条件保持一致 */
export function validateParsedPayload(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AuthError('invalid_resume_parsed', '解析结果必须为对象');
  }
  if (!parsed.basic || typeof parsed.basic !== 'object' || Array.isArray(parsed.basic)) {
    throw new AuthError('invalid_resume_parsed', '解析结果缺少 basic 对象');
  }
  if (!Array.isArray(parsed.skills) || !Array.isArray(parsed.experiences)) {
    throw new AuthError('invalid_resume_parsed', '解析结果缺少 skills/experiences 数组');
  }
  return parsed;
}

/** base64 → Buffer：严格校验大小与 PDF 魔数，避免把任意二进制存进简历库 */
export function decodePdfBase64(base64) {
  if (typeof base64 !== 'string' || base64.length === 0) {
    throw new AuthError('invalid_resume_file', '缺少简历原 PDF 内容');
  }
  // base64 长度上限：5MB 文件编码后约 6.99MB，留出余量后超过即拒绝
  if (base64.length > Math.ceil((RESUME_MAX_BYTES * 4) / 3) + 1024) {
    throw new AuthError('resume_too_large', '简历 PDF 超过 5MB 上限', 413);
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0) {
    throw new AuthError('invalid_resume_file', '简历 PDF 内容为空');
  }
  if (buffer.length > RESUME_MAX_BYTES) {
    throw new AuthError('resume_too_large', '简历 PDF 超过 5MB 上限', 413);
  }
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new AuthError('invalid_resume_file', '文件不是有效的 PDF（缺少 %PDF- 文件头）');
  }
  return buffer;
}

function metaFromRow(row) {
  return {
    id: row.id,
    name: row.name,
    originalFilename: row.original_filename,
    fileSize: row.file_size,
    sha256: row.sha256,
    isDefault: row.is_default === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function detailFromRow(row) {
  return {
    ...metaFromRow(row),
    parsed: parseJson(row.parsed_json, null),
    edited: parseJson(row.edited_json, { version: 1, sections: [] }),
  };
}

/**
 * @param {object} opts
 * @param {import('node:sqlite').DatabaseSync} opts.db
 * @param {() => string} opts.isoNow
 */
export function createResumeStore({ db, isoNow }) {
  const selectMaxId = db.prepare(`
    SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS maxSeq FROM resume_versions WHERE id LIKE 'RV-%'
  `);
  const insert = db.prepare(`
    INSERT INTO resume_versions (id, user_id, name, original_filename, mime_type, file_size, sha256,
                                 original_blob, parsed_json, edited_json, is_default, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectList = db.prepare(`
    SELECT id, name, original_filename, file_size, sha256, is_default, created_at, updated_at
    FROM resume_versions WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `);
  const selectCount = db.prepare('SELECT COUNT(*) AS count FROM resume_versions WHERE user_id = ?');
  const selectDetail = db.prepare(`
    SELECT id, name, original_filename, file_size, sha256, is_default, created_at, updated_at,
           parsed_json, edited_json
    FROM resume_versions WHERE user_id = ? AND id = ?
  `);
  const selectOriginal = db.prepare(`
    SELECT original_blob, mime_type, original_filename, name
    FROM resume_versions WHERE user_id = ? AND id = ?
  `);
  const selectDefault = db.prepare(`
    SELECT id, name, original_filename, file_size, sha256, is_default, created_at, updated_at
    FROM resume_versions WHERE user_id = ? AND is_default = 1
  `);
  const updateName = db.prepare(`
    UPDATE resume_versions SET name = ?, updated_at = ? WHERE user_id = ? AND id = ?
  `);
  const clearDefaults = db.prepare(`
    UPDATE resume_versions SET is_default = 0, updated_at = ? WHERE user_id = ? AND is_default = 1
  `);
  const setDefault = db.prepare(`
    UPDATE resume_versions SET is_default = 1, updated_at = ? WHERE user_id = ? AND id = ?
  `);
  const findRow = db.prepare('SELECT id FROM resume_versions WHERE user_id = ? AND id = ?');

  function nextId() {
    const row = selectMaxId.get();
    return `RV-${String((row?.maxSeq ?? 0) + 1).padStart(4, '0')}`;
  }

  function createVersion(input) {
    const {
      userId,
      name,
      originalFilename,
      mimeType = 'application/pdf',
      buffer,
      parsed,
      edited,
      isDefault = false,
    } = input;
    const parsedPayload = validateParsedPayload(parsed);
    const editedPayload = validateEditedPayload(edited);
    const timestamp = isoNow();
    const sha256 = createHash('sha256').update(buffer).digest('hex');

    return withTransaction(db, () => {
      const id = nextId();
      const count = selectCount.get(userId)?.count ?? 0;
      const makeDefault = isDefault === true || count === 0;
      if (makeDefault) clearDefaults.run(timestamp, userId);
      insert.run(
        id,
        userId,
        name,
        originalFilename,
        mimeType,
        buffer.length,
        sha256,
        buffer,
        JSON.stringify(parsedPayload),
        JSON.stringify(editedPayload),
        makeDefault ? 1 : 0,
        timestamp,
        timestamp,
      );
      return detailFromRow(selectDetail.get(userId, id));
    });
  }

  function listVersions(userId) {
    return selectList.all(userId).map(metaFromRow);
  }

  function getVersion(userId, id) {
    const row = selectDetail.get(userId, id);
    if (!row) throw new AuthError('resume_not_found', '简历版本不存在', 404);
    return detailFromRow(row);
  }

  function getOriginal(userId, id) {
    const row = selectOriginal.get(userId, id);
    if (!row) throw new AuthError('resume_not_found', '简历版本不存在', 404);
    return {
      buffer: Buffer.from(row.original_blob),
      mimeType: row.mime_type,
      filename: row.original_filename,
      name: row.name,
    };
  }

  function getDefault(userId) {
    const row = selectDefault.get(userId);
    return row ? metaFromRow(row) : null;
  }

  function rename(userId, id, name) {
    if (!findRow.get(userId, id)) throw new AuthError('resume_not_found', '简历版本不存在', 404);
    updateName.run(name, isoNow(), userId, id);
    return getVersion(userId, id);
  }

  function makeDefault(userId, id) {
    if (!findRow.get(userId, id)) throw new AuthError('resume_not_found', '简历版本不存在', 404);
    return withTransaction(db, () => {
      const timestamp = isoNow();
      clearDefaults.run(timestamp, userId);
      setDefault.run(timestamp, userId, id);
      return getVersion(userId, id);
    });
  }

  function count(userId) {
    return selectCount.get(userId)?.count ?? 0;
  }

  return { createVersion, listVersions, getVersion, getOriginal, getDefault, rename, makeDefault, count };
}
