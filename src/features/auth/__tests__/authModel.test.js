// S54 前端认证纯逻辑：表单校验、错误文案、档案补丁、base64 与格式化。
import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import {
  authErrorMessage,
  bytesToBase64,
  buildProfilePatch,
  formatFileSize,
  formatVersionTime,
  validateLoginForm,
  validateRegisterForm,
} from '../authModel';

const candidate = {
  id: 'U-1',
  name: 'Alice',
  targetDirections: ['数据分析'],
  preferredCities: ['杭州'],
  education: '硕士',
  cohort: '2027 届',
  skills: ['SQL'],
  experiences: [
    { kind: '实习', name: '公司', role: '分析', period: '2025', description: '描述', metrics: ['+10%'] },
  ],
  source: { isFictional: false, label: '账号个人档案' },
};

describe('登录注册表单校验', () => {
  it('登录只要求非空用户名与密码', () => {
    expect(validateLoginForm({ username: '', password: 'x' })).toBe('请输入用户名');
    expect(validateLoginForm({ username: 'a', password: '' })).toBe('请输入密码');
    expect(validateLoginForm({ username: 'a', password: 'x' })).toBeNull();
  });

  it('注册校验用户名规则、密码长度与昵称长度', () => {
    expect(validateRegisterForm({ username: 'ab', password: 'password123', nickname: '' })).toContain(
      '3–24',
    );
    expect(validateRegisterForm({ username: 'a-b', password: 'password123', nickname: '' })).toContain(
      '字母、数字与下划线',
    );
    expect(validateRegisterForm({ username: 'alice_01', password: 'short', nickname: '' })).toContain(
      '至少 8 位',
    );
    expect(
      validateRegisterForm({ username: 'alice_01', password: 'password123', nickname: 'x'.repeat(33) }),
    ).toContain('32');
    expect(validateRegisterForm({ username: 'alice_01', password: 'password123', nickname: '小A' })).toBeNull();
  });
});

describe('认证错误文案', () => {
  it('统一登录错误不区分账号是否存在，限流保留等待秒数', () => {
    expect(authErrorMessage(new ApiError('invalid_credentials', '用户名或密码不正确'))).toBe(
      '用户名或密码不正确',
    );
    expect(authErrorMessage(new ApiError('username_taken', '该用户名已被注册'))).toContain('已被注册');
    expect(authErrorMessage(new ApiError('rate_limited', '登录尝试过多，请 60 秒后再试'))).toContain(
      '60 秒',
    );
    expect(authErrorMessage(new ApiError('auth_required', '请先登录'))).toContain('请先登录');
    expect(authErrorMessage(new ApiError('csrf_origin_missing', 'x'))).toContain('来源校验失败');
    expect(authErrorMessage(new TypeError('Failed to fetch'))).toContain('无法连接服务');
    expect(authErrorMessage(new Error('未知错误'))).toBe('未知错误');
    expect(authErrorMessage('boom')).toBe('操作失败，请稍后重试');
  });
});

describe('档案补丁与工具函数', () => {
  it('只提交可编辑字段，数组与经历深拷贝，不携带 id/source', () => {
    const patch = buildProfilePatch(candidate);
    expect(patch).not.toHaveProperty('id');
    expect(patch).not.toHaveProperty('source');
    expect(patch.name).toBe('Alice');
    expect(patch.experiences[0]).not.toBe(candidate.experiences[0]);

    patch.skills.push('Excel');
    patch.experiences[0].metrics.push('+20%');
    expect(candidate.skills).toEqual(['SQL']);
    expect(candidate.experiences[0].metrics).toEqual(['+10%']);
  });

  it('bytesToBase64 与 Node Buffer 结果一致', () => {
    const bytes = new Uint8Array([0, 1, 2, 254, 255]);
    expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    const large = new Uint8Array(70000).map((_, index) => index % 256);
    expect(bytesToBase64(large)).toBe(Buffer.from(large).toString('base64'));
  });

  it('文件大小与版本时间格式化', () => {
    expect(formatFileSize(0)).toBe('0 KB');
    expect(formatFileSize(512)).toBe('1 KB');
    expect(formatFileSize(108887)).toBe('106 KB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatVersionTime('not-a-date')).toBe('not-a-date');
    expect(formatVersionTime('2026-12-14T01:02:03.000Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
});
