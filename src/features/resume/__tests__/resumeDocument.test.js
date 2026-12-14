import { describe, expect, it } from 'vitest';
import { buildDocumentSections, serializeResume } from '../resumeDocument';

describe('简历编辑稿导出', () => {
  it('导出用户改过的标题和正文，包括自定义板块，不带入空白占位', () => {
    const sections = buildDocumentSections({
      documentSections: [{ kind: 'education', title: '教育背景', body: '旧稿' }],
    });
    expect(sections.find((section) => section.kind === 'personal')?.body).toBe('');
    sections[0] = { ...sections[0], title: '教育经历', body: '已核对的教育信息' };
    sections.push({ id: 'manual-1', kind: 'custom', title: '作品', body: '附件说明' });
    expect(serializeResume(sections, 'markdown')).toBe('## 教育经历\n\n已核对的教育信息\n\n## 作品\n\n附件说明');
    expect(serializeResume(sections, 'text')).toBe('教育经历\n\n已核对的教育信息\n\n作品\n\n附件说明');
  });
});
