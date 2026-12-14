import type { ParsedResume } from '@/types';

export interface ResumeSection {
  id: string;
  kind: string;
  title: string;
  body: string;
}

const COMPLETE_SECTIONS = [
  ['profile', '个人信息'],
  ['education', '教育经历'],
  ['internship', '实习经历'],
  ['project', '项目经历'],
  ['personal', '个人经历'],
] as const;

export function buildDocumentSections(parsed: ParsedResume): ResumeSection[] {
  const sections = (parsed.documentSections ?? []).map((section, index) => ({
    ...section,
    kind: section.kind === 'preamble' ? 'profile' : section.kind,
    id: `parsed-${index}`,
  }));
  if (!sections.length && parsed.meta?.rawText.trim()) {
    sections.push({ id: 'parsed-original', kind: 'full', title: '待归类原文', body: parsed.meta.rawText });
  }
  if (sections.some((section) => section.kind !== 'full')) {
    for (const [kind, title] of COMPLETE_SECTIONS) {
      if (!sections.some((section) => section.kind === kind)) {
        sections.push({ id: `missing-${kind}`, kind, title, body: '' });
      }
    }
  }
  return sections;
}

export function serializeResume(sections: ResumeSection[], format: 'markdown' | 'text'): string {
  return sections
    .filter((section) => section.body.trim())
    .map((section) => {
      const title = section.title.trim().replace(/[\r\n]+/g, ' ') || '附加信息';
      return `${format === 'markdown' ? '## ' : ''}${title}\n\n${section.body.trim()}`;
    })
    .join('\n\n');
}
