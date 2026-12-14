// S54 简历版本纯逻辑：编辑稿序列化 / 恢复校验 / 下载文件名。
// 纪律：不 import React/DOM/fetch，node 可直接单测；坏数据一律返回 null，不抛错。
import type { ResumeEditedPayload, ResumeVersionMeta } from '@/types';
import type { ResumeSection } from './resumeDocument';

/** 编辑器 sections → 服务端编辑稿载荷（深拷贝，防止引用被后续编辑改写） */
export function buildEditedPayload(sections: ResumeSection[]): ResumeEditedPayload {
  return {
    version: 1,
    sections: sections.map((section) => ({
      id: section.id,
      kind: section.kind,
      title: section.title,
      body: section.body,
    })),
  };
}

/** 服务端编辑稿 → 编辑器 sections：结构不合法返回 null，由组件提示并停止恢复 */
export function parseEditedPayload(value: unknown): ResumeSection[] | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const payload = value as { sections?: unknown };
  if (!Array.isArray(payload.sections) || payload.sections.length === 0) return null;
  const sections: ResumeSection[] = [];
  for (const raw of payload.sections) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.id !== 'string' ||
      typeof item.kind !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.body !== 'string'
    ) {
      return null;
    }
    sections.push({ id: item.id, kind: item.kind, title: item.title, body: item.body });
  }
  return sections;
}

/** 由上传文件名生成版本名：去掉扩展名与首尾空白，空则回落「未命名简历」 */
export function resumeVersionNameFromFilename(filename: string): string {
  const base = typeof filename === 'string' ? filename.replace(/\.pdf$/i, '').trim() : '';
  return base.length > 0 ? base.slice(0, 80) : '未命名简历';
}

/** 下载文件名：优先原文件名，缺失时用版本名 + .pdf；剥离路径分隔符 */
export function resumeDownloadName(meta: Pick<ResumeVersionMeta, 'name' | 'originalFilename'>): string {
  const source = (meta.originalFilename || `${meta.name}.pdf`).split(/[\\/]/).pop() ?? 'resume.pdf';
  const safe = source.replace(/[\\/:*?"<>|]/g, '_').trim();
  return safe.length > 0 ? safe : 'resume.pdf';
}
