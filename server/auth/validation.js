// S54 账号字段校验纯函数：用户名用于登录，不使用邮箱，也不冒充已验证邮箱。
// 纪律：所有校验只返回结构化结果或抛 AuthError，不触网、不读环境。
import { AuthError } from './errors.js';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 24;
export const NICKNAME_MAX_LENGTH = 32;
export const USERNAME_PATTERN = /^[A-Za-z0-9_]+$/;

/** 用户名规范化：trim 后校验字符与长度；错误信息直接告诉用户可用规则 */
export function normalizeUsername(raw) {
  if (typeof raw !== 'string') {
    throw new AuthError('invalid_username', '用户名必须为字符串');
  }
  const username = raw.trim();
  if (username.length < USERNAME_MIN_LENGTH || username.length > USERNAME_MAX_LENGTH) {
    throw new AuthError(
      'invalid_username',
      `用户名长度需为 ${USERNAME_MIN_LENGTH}–${USERNAME_MAX_LENGTH} 位`,
    );
  }
  if (!USERNAME_PATTERN.test(username)) {
    throw new AuthError('invalid_username', '用户名只能包含字母、数字与下划线');
  }
  return username;
}

/** 昵称可空；空时回落用户名。个人昵称允许中文与空格，最长 32 字符 */
export function normalizeNickname(raw, fallback) {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') {
    throw new AuthError('invalid_nickname', '昵称必须为字符串');
  }
  const nickname = raw.trim();
  if (nickname.length === 0) return fallback;
  if (nickname.length > NICKNAME_MAX_LENGTH) {
    throw new AuthError('invalid_nickname', `昵称不能超过 ${NICKNAME_MAX_LENGTH} 个字符`);
  }
  return nickname;
}

/** 简历版本名：可读、有长度上限，不允许空白 */
export function normalizeResumeName(raw, fallback = '未命名简历') {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (name.length === 0) return fallback;
  if (name.length > 80) {
    throw new AuthError('invalid_resume_name', '简历版本名不能超过 80 个字符');
  }
  return name;
}

/** 文件名只保留展示用途，剥离路径分隔符，长度上限 200 */
export function normalizeFileName(raw, fallback = 'resume.pdf') {
  const value = typeof raw === 'string' ? raw.trim() : '';
  const base = value.split(/[\\/]/).pop();
  if (!base) return fallback;
  return base.slice(0, 200);
}

/** 用户 id 只由服务端生成，前端传入的一律丢弃；此处只做格式自检 */
export function isServerUserId(value) {
  return typeof value === 'string' && /^U-[a-f0-9]{32}$/.test(value);
}
