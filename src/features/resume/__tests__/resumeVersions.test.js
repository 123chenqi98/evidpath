// S54 简历版本编辑稿序列化 / 恢复校验 / 下载文件名。
import { describe, expect, it } from 'vitest';
import {
  buildEditedPayload,
  parseEditedPayload,
  resumeDownloadName,
  resumeVersionNameFromFilename,
} from '../resumeVersions';

const sections = [
  { id: 's1', kind: 'profile', title: '个人信息', body: 'Alice' },
  { id: 's2', kind: 'internship', title: '实习经历', body: '分析' },
];

describe('简历版本纯逻辑', () => {
  it('编辑稿序列化与恢复往返一致，且序列化为深拷贝', () => {
    const payload = buildEditedPayload(sections);
    expect(payload).toEqual({ version: 1, sections });
    expect(payload.sections[0]).not.toBe(sections[0]);
    expect(parseEditedPayload(payload)).toEqual(sections);

    payload.sections[0].body = 'changed';
    expect(sections[0].body).toBe('Alice');
  });

  it('坏编辑稿一律返回 null，不抛错', () => {
    expect(parseEditedPayload(null)).toBeNull();
    expect(parseEditedPayload({})).toBeNull();
    expect(parseEditedPayload({ sections: [] })).toBeNull();
    expect(parseEditedPayload({ sections: [{ id: 1 }] })).toBeNull();
    expect(parseEditedPayload({ sections: 'x' })).toBeNull();
  });

  it('版本名与下载文件名：去扩展名、空值兜底、剥离路径与控制字符', () => {
    expect(resumeVersionNameFromFilename('李明-简历.pdf')).toBe('李明-简历');
    expect(resumeVersionNameFromFilename('   .pdf')).toBe('未命名简历');
    expect(resumeVersionNameFromFilename('')).toBe('未命名简历');

    expect(resumeDownloadName({ name: '版本A', originalFilename: 'a/b/简历.pdf' })).toBe('简历.pdf');
    expect(resumeDownloadName({ name: '版本A', originalFilename: '' })).toBe('版本A.pdf');
    expect(resumeDownloadName({ name: '版本A', originalFilename: 'a<b>.pdf' })).toBe('a_b_.pdf');
  });
});
