// S15 候选人档案校验/规范化与解析结果映射：纯函数模块。
// 不 import 任何 IO/DOM 模块，不使用 Date/Math.random，node 环境可直接单测。
// 设计决策 D1：store 只持有 Candidate 原始档案形态，ParsedResume 经本模块映射为 Candidate 草稿。

const EDUCATION_LEVELS = ['大专', '本科', '硕士', '博士'];
const EXPERIENCE_KINDS = ['实习', '项目', '竞赛', '校园'];

/** 档案 store 业务错误：code 供路由层映射 HTTP 状态码（校验类 400，id 锁死 403） */
export class CandidateStoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CandidateStoreError';
    this.code = code;
  }
}

/** 本机档案固定 id：空档案与后续保存共用同一 id，保证 id 锁定语义不变 */
export const LOCAL_CANDIDATE_ID = 'CAND-LOCAL-001';

/**
 * S56 空档案：没有任何虚构候选人内容。
 * 姓名/学历/届别为空串，方向/城市/技能/经历为空数组，来源标注为「本机求职档案」。
 * 空档案用于触发 profile_required 门禁，绝不用于打分。
 */
export function createEmptyCandidate() {
  return {
    id: LOCAL_CANDIDATE_ID,
    name: '',
    targetDirections: [],
    preferredCities: [],
    education: '',
    cohort: '',
    skills: [],
    experiences: [],
    source: { isFictional: false, label: '本机求职档案' },
  };
}

/** 档案是否具备可评分的最小事实：姓名非空即视为已保存过档案 */
export function isCandidateFilled(candidate) {
  return Boolean(candidate && typeof candidate.name === 'string' && candidate.name.trim().length > 0);
}

/** 深拷贝：Candidate 形状全为 JSON 兼容数据，结构化克隆即可隔离引用 */
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function trimString(value, field) {
  if (typeof value !== 'string') {
    throw new CandidateStoreError('invalid_request_body', `字段 ${field} 必须为字符串`);
  }
  return value.trim();
}

/**
 * 字符串数组规范化：逐项 trim、过滤空串、去重保序。
 * 顶层数组字段（方向/城市/技能）用；非数组抛 invalid_request_body。
 */
function normalizeDedupedList(value, field) {
  if (!Array.isArray(value)) {
    throw new CandidateStoreError('invalid_request_body', `字段 ${field} 必须为数组`);
  }
  const seen = new Set();
  const result = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      throw new CandidateStoreError('invalid_request_body', `字段 ${field} 的元素必须为字符串`);
    }
    const text = entry.trim();
    if (text.length === 0 || seen.has(text)) continue;
    seen.add(text);
    result.push(text);
  }
  return result;
}

/**
 * 经历 metrics 规范化：trim、过滤空串、保序（不去重，指标允许同义重复）。
 */
function normalizeMetrics(value, field) {
  if (!Array.isArray(value)) {
    throw new CandidateStoreError('invalid_request_body', `字段 ${field} 必须为数组`);
  }
  const result = [];
  for (const entry of value) {
    if (typeof entry !== 'string') {
      throw new CandidateStoreError('invalid_request_body', `字段 ${field} 的元素必须为字符串`);
    }
    const text = entry.trim();
    if (text.length > 0) result.push(text);
  }
  return result;
}

function normalizeExperience(raw, index) {
  if (!isPlainObject(raw)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      `第 ${index + 1} 段经历必须为对象`,
    );
  }
  if (!EXPERIENCE_KINDS.includes(raw.kind)) {
    throw new CandidateStoreError(
      'invalid_experience_kind',
      `第 ${index + 1} 段经历 kind 非法：${String(raw.kind)}`,
    );
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length === 0) {
    throw new CandidateStoreError(
      'invalid_request_body',
      `第 ${index + 1} 段经历 name 不能为空`,
    );
  }
  // role/period/description 为可选文本：trim 后允许空串，非字符串按空串处理
  const role = typeof raw.role === 'string' ? raw.role.trim() : '';
  const period = typeof raw.period === 'string' ? raw.period.trim() : '';
  const description =
    typeof raw.description === 'string' ? raw.description.trim() : '';
  const metrics = normalizeMetrics(raw.metrics ?? [], `experiences[${index}].metrics`);
  return { kind: raw.kind, name, role, period, description, metrics };
}

/**
 * 把请求体规范化为完整合法的 Candidate（与 seed 同形状），供 store 整体替换。
 * 允许全量或仅含可编辑字段的部分字段；缺失字段回落 seed。
 * - id 锁死：请求体 id 与 seed.id 不一致抛 candidate_id_locked
 * - source 服务端托管：请求体 source 一律忽略
 */
export function normalizeCandidatePatch(seed, body) {
  if (!isPlainObject(body)) {
    throw new CandidateStoreError('invalid_request_body', '请求体必须为对象');
  }

  if (body.id !== undefined && body.id !== seed.id) {
    throw new CandidateStoreError('candidate_id_locked', `候选人 id 锁定为 ${seed.id}`);
  }

  const name = body.name !== undefined ? trimString(body.name, 'name') : seed.name;
  if (name.length === 0) {
    throw new CandidateStoreError('invalid_request_body', 'name 不能为空字符串');
  }

  const education =
    body.education !== undefined ? trimString(body.education, 'education') : seed.education;
  if (!EDUCATION_LEVELS.includes(education)) {
    throw new CandidateStoreError('invalid_education', `非法学历：${education}`);
  }

  const cohort = body.cohort !== undefined ? trimString(body.cohort, 'cohort') : seed.cohort;

  const targetDirections =
    body.targetDirections !== undefined
      ? normalizeDedupedList(body.targetDirections, 'targetDirections')
      : clone(seed.targetDirections);
  const preferredCities =
    body.preferredCities !== undefined
      ? normalizeDedupedList(body.preferredCities, 'preferredCities')
      : clone(seed.preferredCities);
  const skills =
    body.skills !== undefined ? normalizeDedupedList(body.skills, 'skills') : clone(seed.skills);

  let experiences;
  if (body.experiences !== undefined) {
    if (!Array.isArray(body.experiences)) {
      throw new CandidateStoreError('invalid_request_body', '字段 experiences 必须为数组');
    }
    experiences = body.experiences.map((raw, index) => normalizeExperience(raw, index));
  } else {
    experiences = clone(seed.experiences);
  }

  return {
    id: seed.id,
    name,
    targetDirections,
    preferredCities,
    education,
    cohort,
    skills,
    experiences,
    // source 永远沿用种子，忽略请求体
    source: clone(seed.source),
  };
}

/**
 * S28b 请求档案完整校验纯函数：不接收 seed、不做任何字段回落。
 * 与 normalizeCandidatePatch 的分工：后者面向服务端单例的部分字段校正（缺字段回落 seed、
 * 坏枚举细分 invalid_education/invalid_experience_kind）；本函数面向「随单次请求传输的完整
 * Candidate」，只校验完整档案的可编辑字段，任何非法统一抛 invalid_request_body（不细分错误码），
 * 合法返回深拷贝隔离调用方引用，不做 trim/去重等规范化，保持请求档案原样。
 */
export function validateCandidate(body) {
  if (!isPlainObject(body)) {
    throw new CandidateStoreError('invalid_request_body', '请求档案必须为对象');
  }
  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    throw new CandidateStoreError('invalid_request_body', 'name 必须为非空字符串');
  }
  if (!EDUCATION_LEVELS.includes(body.education)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      `education 必须为四值枚举之一：${EDUCATION_LEVELS.join('、')}`,
    );
  }
  if (typeof body.cohort !== 'string') {
    throw new CandidateStoreError('invalid_request_body', '字段 cohort 必须为字符串');
  }
  for (const field of ['targetDirections', 'preferredCities', 'skills']) {
    if (!Array.isArray(body[field]) || body[field].some((entry) => typeof entry !== 'string')) {
      throw new CandidateStoreError('invalid_request_body', `字段 ${field} 必须为字符串数组`);
    }
  }
  if (!Array.isArray(body.experiences)) {
    throw new CandidateStoreError('invalid_request_body', '字段 experiences 必须为数组');
  }
  body.experiences.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      throw new CandidateStoreError(
        'invalid_request_body',
        `第 ${index + 1} 段经历必须为对象`,
      );
    }
    if (!EXPERIENCE_KINDS.includes(raw.kind)) {
      throw new CandidateStoreError(
        'invalid_request_body',
        `第 ${index + 1} 段经历 kind 非法：${String(raw.kind)}`,
      );
    }
    if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
      throw new CandidateStoreError(
        'invalid_request_body',
        `第 ${index + 1} 段经历 name 必须为非空字符串`,
      );
    }
    if (!Array.isArray(raw.metrics) || raw.metrics.some((entry) => typeof entry !== 'string')) {
      throw new CandidateStoreError(
        'invalid_request_body',
        `第 ${index + 1} 段经历 metrics 必须为字符串数组`,
      );
    }
  });
  return clone(body);
}

/**
 * S14 ParsedResume → Candidate 草稿（不落库）。
 * 零伪造（D5）：basic 的 null 回落空串不回造；ParsedExperience 无 description 字段，
 * 映射结果 description 固定空串；actionWords/toolStack 是派生量，丢弃不进 Candidate。
 * 纯函数、确定性：同输入两次调用结果深相等。
 */
export function buildCandidateFromParsed(seed, parsed) {
  if (!isPlainObject(parsed) || !isPlainObject(parsed.basic)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      'parsed 档案结构缺失：basic 必须为对象',
    );
  }
  const { basic } = parsed;
  if (!Array.isArray(parsed.skills) || !Array.isArray(parsed.experiences)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      'parsed 档案结构缺失：skills/experiences 必须为数组',
    );
  }
  if (!Array.isArray(basic.targetDirections) || !Array.isArray(basic.preferredCities)) {
    throw new CandidateStoreError(
      'invalid_request_body',
      'parsed.basic 的 targetDirections/preferredCities 必须为数组',
    );
  }

  const experiences = parsed.experiences.map((raw, index) => {
    if (!isPlainObject(raw)) {
      throw new CandidateStoreError(
        'invalid_request_body',
        `第 ${index + 1} 段解析经历结构非法`,
      );
    }
    return {
      kind: typeof raw.kind === 'string' ? raw.kind : '',
      name: typeof raw.name === 'string' ? raw.name : '',
      role: typeof raw.role === 'string' ? raw.role : '',
      period: typeof raw.period === 'string' ? raw.period : '',
      // ParsedExperience 没有 description，禁止编造
      description: '',
      metrics: Array.isArray(raw.metrics)
        ? normalizeMetrics(raw.metrics, `parsed.experiences[${index}].metrics`)
        : [],
    };
  });

  return {
    id: seed.id,
    name: typeof basic.name === 'string' ? basic.name : '',
    targetDirections: normalizeDedupedList(basic.targetDirections, 'basic.targetDirections'),
    preferredCities: normalizeDedupedList(basic.preferredCities, 'basic.preferredCities'),
    education: typeof basic.education === 'string' ? basic.education : '',
    cohort: typeof basic.cohort === 'string' ? basic.cohort : '',
    skills: normalizeDedupedList(parsed.skills, 'skills'),
    experiences,
    source: clone(seed.source),
  };
}

/** 深比较：供 edited 标识与保存按钮禁用判断 */
export function isCandidateEdited(seed, current) {
  return JSON.stringify(seed) !== JSON.stringify(current);
}
