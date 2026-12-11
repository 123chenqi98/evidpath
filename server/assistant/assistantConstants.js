// S42 助手模型接入常量：超时、字段上限、降级原因与面向用户的固定文案。
// 纪律：本文件不含任何密钥读写逻辑；文案里不允许出现凭据字段占位，避免误回显。

/** 单次模型调用硬超时（任务书要求 15s） */
export const ASSISTANT_TIMEOUT_MS = 15000;

/** 字段上限：请求进入即校验，超限按未配置/非法请求处理，不做截断后转发 */
export const ASSISTANT_MAX_QUESTION_LENGTH = 2000;
export const ASSISTANT_MAX_BASE_URL_LENGTH = 300;
export const ASSISTANT_MAX_MODEL_LENGTH = 80;
export const ASSISTANT_MAX_API_KEY_LENGTH = 400;
export const ASSISTANT_MAX_ANSWER_LENGTH = 4000;

/** 模型名缺省值：与既有评分层 llmClient 保持同一口径 */
export const ASSISTANT_DEFAULT_MODEL = 'gpt-4o-mini';

/** AI 输出固定标注，前端回答卡原样展示 */
export const ASSISTANT_AI_NOTICE = 'AI 生成，仅供参考';

/** 降级原因机器码：与路由信封 degradeReason 一一对齐 */
export const ASSISTANT_DEGRADE_REASONS = {
  notConfigured: 'assistant_not_configured',
  timeout: 'assistant_timeout',
  httpError: 'assistant_http_error',
  networkError: 'assistant_network_error',
  badPayload: 'assistant_bad_payload',
};

/** 面向用户的降级文案：只说原因与可重试动作，不含任何请求细节 */
export const ASSISTANT_ERROR_MESSAGES = {
  notConfigured: '未填写模型 Key，本次仍走内置规则指令，不会编造回答。',
  timeout: `模型响应超过 ${ASSISTANT_TIMEOUT_MS / 1000} 秒未返回，可重试或检查 Base URL 与网络。`,
  httpError: '模型服务返回错误状态，请检查 Key 是否有该模型的调用权限。',
  networkError: '无法连接模型服务，请检查 Base URL 与网络后重试。',
  badPayload: '模型返回内容不符合预期，可重试或更换模型名。',
  invalidRequest: '提问内容为空或超出长度上限。',
};
