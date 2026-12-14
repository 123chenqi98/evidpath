// S54 账号持久化：认证域统一业务错误。
// code 供路由层映射 HTTP 状态码与前端提示，message 面向用户，不含任何密钥/哈希。
export class AuthError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

/** 路由错误信封：只处理 AuthError，其余异常交给 Express 默认 500（日志不打印请求体） */
export function sendAuthError(res, err) {
  if (!(err instanceof AuthError)) return false;
  res.status(err.status).json({ error: { code: err.code, message: err.message } });
  return true;
}
