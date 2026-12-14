// S54 密码哈希：scrypt + 随机盐，异步校验，绝不存明文。
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, validatePassword } from '../password.js';

describe('密码哈希与校验', () => {
  it('同一密码两次哈希得到不同盐与不同密文，且都能校验通过', async () => {
    const first = await hashPassword('correct horse battery staple');
    const second = await hashPassword('correct horse battery staple');

    expect(first.algorithm).toBe('scrypt');
    expect(first.params.N).toBe(16384);
    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
    expect(first.hash).not.toContain('correct horse');
    expect(await verifyPassword('correct horse battery staple', first)).toBe(true);
    expect(await verifyPassword('correct horse battery staple', second)).toBe(true);
  });

  it('错误密码、空密码、损坏记录一律返回 false 而不抛错', async () => {
    const record = await hashPassword('password123');
    expect(await verifyPassword('password124', record)).toBe(false);
    expect(await verifyPassword('', record)).toBe(false);
    expect(await verifyPassword('password123', null)).toBe(false);
    expect(await verifyPassword('password123', { algorithm: 'scrypt' })).toBe(false);
    expect(await verifyPassword('password123', { ...record, hash: 'not-base64' })).toBe(false);
    expect(await verifyPassword('password123', { ...record, algorithm: 'plain' })).toBe(false);
  });

  it('密码长度边界：少于 8 位、超过 128 位拒绝，8–128 位通过', () => {
    expect(validatePassword('1234567').ok).toBe(false);
    expect(validatePassword('12345678').ok).toBe(true);
    expect(validatePassword('x'.repeat(128)).ok).toBe(true);
    expect(validatePassword('x'.repeat(129)).ok).toBe(false);
    expect(validatePassword(undefined).ok).toBe(false);
    expect(validatePassword('').message).toBe('请输入密码');
  });
});
