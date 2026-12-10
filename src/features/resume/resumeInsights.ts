// S25 简历解析覆盖度纯函数模块：把 ParsedResume 推导为结果页可直接渲染的覆盖度视图模型。
// 纪律（范式对齐 resumeGapModel.ts）：
// 1. 只 import type，不 import React/DOM/fetch/localStorage，node 环境可直接单测；
// 2. 纯映射、同输入同输出、不可变，不修改入参，证据（evidence）原样透传不改写；
// 3. JSON 入口无 meta 时 confidence 兜底 low、evidence 兜底 null，不伪造证据。
import type { ParsedResume } from '@/types';
import type { FieldEvidence } from '@/types/parsed';

/** 覆盖度统计的六个字段 key（与 ParsedResumeMeta.fields 的键一一对应） */
export type ResumeCoverageFieldKey =
  | 'name'
  | 'education'
  | 'cohort'
  | 'targetDirections'
  | 'preferredCities'
  | 'skills';

export interface ResumeCoverageField {
  key: ResumeCoverageFieldKey;
  /** 中文展示标签 */
  label: string;
  /** 是否已识别出有效值 */
  recognized: boolean;
  confidence: FieldEvidence['confidence'];
  /** 命中该取值的原文片段；无 meta / 未识别时为 null，禁止伪造 */
  evidence: string | null;
}

export interface ResumeCoverage {
  fields: ResumeCoverageField[];
  /** 六字段中已识别数量 */
  recognizedCount: number;
  /** 固定为 6 */
  totalCount: number;
  /** 0–100 整数百分比 */
  coveragePercent: number;
  /** 未识别字段的中文标签集合（按字段固定顺序） */
  missingLabels: string[];
  experienceCount: number;
  skillCount: number;
  /** 联系方式是否齐备：手机与邮箱均识别到才为 true */
  contactReady: boolean;
}

/** 六字段固定顺序与中文标签，保证同输入同输出、渲染顺序稳定 */
const FIELD_DEFS: ReadonlyArray<{ key: ResumeCoverageFieldKey; label: string }> = [
  { key: 'name', label: '姓名' },
  { key: 'education', label: '学历' },
  { key: 'cohort', label: '届别' },
  { key: 'targetDirections', label: '目标方向' },
  { key: 'preferredCities', label: '偏好城市' },
  { key: 'skills', label: '技能' },
];

const LOW_EVIDENCE: FieldEvidence = { confidence: 'low', evidence: null };

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * 由 ParsedResume 确定性推导解析覆盖度。
 * 识别口径：标量字段非空字符串即识别；数组字段长度 > 0 即识别。
 * contacts（手机+邮箱）不计入六字段，单独以 contactReady 表示「两者齐备」。
 */
export function buildResumeCoverage(parsed: ParsedResume): ResumeCoverage {
  const basic = parsed?.basic;
  const skills = asArray(parsed?.skills);
  const experiences = asArray(parsed?.experiences);
  const metaFields = parsed?.meta?.fields;

  const recognizedByKey: Record<ResumeCoverageFieldKey, boolean> = {
    name: typeof basic?.name === 'string' && basic.name.trim().length > 0,
    education: typeof basic?.education === 'string' && basic.education.trim().length > 0,
    cohort: typeof basic?.cohort === 'string' && basic.cohort.trim().length > 0,
    targetDirections: asArray(basic?.targetDirections).length > 0,
    preferredCities: asArray(basic?.preferredCities).length > 0,
    skills: skills.length > 0,
  };

  const fields: ResumeCoverageField[] = FIELD_DEFS.map(({ key, label }) => {
    const evidenceMeta: FieldEvidence = metaFields?.[key] ?? LOW_EVIDENCE;
    return {
      key,
      label,
      recognized: recognizedByKey[key],
      confidence: evidenceMeta.confidence,
      evidence: evidenceMeta.evidence,
    };
  });

  const recognizedCount = fields.filter((field) => field.recognized).length;
  const totalCount = FIELD_DEFS.length;
  const missingLabels = fields.filter((field) => !field.recognized).map((field) => field.label);

  const phone = parsed?.contacts?.phone ?? null;
  const email = parsed?.contacts?.email ?? null;

  return {
    fields,
    recognizedCount,
    totalCount,
    coveragePercent: Math.round((recognizedCount / totalCount) * 100),
    missingLabels,
    experienceCount: experiences.length,
    skillCount: skills.length,
    contactReady: Boolean(phone && email),
  };
}
