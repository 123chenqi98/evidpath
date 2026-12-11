// S42 助手模型请求解析与提示词（纯函数，node 环境可直接单测）。
// 纪律：
// 1. 只做归一化与校验，不触网、不落盘、不写日志；任何非法输入返回错误码而非抛异常。
// 2. Key 只在函数内部流转：返回值供单次请求使用，绝不进入文案、错误信息或提示词。
// 3. 提示词明确要求模型只做解释与建议，评分与证据链仍以产品内规则引擎为准。
import {
  ASSISTANT_DEFAULT_MODEL,
  ASSISTANT_ERROR_MESSAGES,
  ASSISTANT_MAX_API_KEY_LENGTH,
  ASSISTANT_MAX_BASE_URL_LENGTH,
  ASSISTANT_MAX_MODEL_LENGTH,
  ASSISTANT_MAX_QUESTION_LENGTH,
} from './assistantConstants.js';

/** http/https 才允许；长度与协议双校验，避免 file:// 等协议被带进 fetch */
function isHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.length > ASSISTANT_MAX_BASE_URL_LENGTH) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Base URL → chat/completions 端点。
 * 兼容三种粘贴方式：仅域名、带版本前缀（/v1）、直接粘贴完整端点；非法协议/超长返回 null。
 */
export function resolveChatCompletionsUrl(baseUrl) {
  const trimmed = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
  if (!isHttpUrl(trimmed)) return null;
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

/**
 * 凭据归一化 + 可配置判定。
 * 返回的 apiKey 仅供本次出站请求使用，调用方禁止写盘、打印或回显。
 */
export function normalizeCredentials(raw) {
  const baseUrl =
    typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : '';
  const apiKey = typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '';
  const model = typeof raw?.model === 'string' ? raw.model.trim() : '';
  const configured =
    isHttpUrl(baseUrl) &&
    apiKey.length > 0 &&
    apiKey.length <= ASSISTANT_MAX_API_KEY_LENGTH &&
    model.length <= ASSISTANT_MAX_MODEL_LENGTH;
  return {
    baseUrl,
    apiKey,
    // 模型名留空时回落缺省值，仍视为已配置；超长模型名按未配置处理，不做静默截断
    model: model || ASSISTANT_DEFAULT_MODEL,
    configured,
  };
}

/**
 * 解析一次问答请求体。
 * @returns {{ok: true, question: string, baseUrl: string, apiKey: string, model: string, configured: boolean}
 *          | {ok: false, code: 'invalid_request_body', message: string}}
 */
export function parseAssistantChatRequest(body) {
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (question.length === 0) {
    return {
      ok: false,
      code: 'invalid_request_body',
      message: `${ASSISTANT_ERROR_MESSAGES.invalidRequest}（question 不能为空）`,
    };
  }
  if (question.length > ASSISTANT_MAX_QUESTION_LENGTH) {
    return {
      ok: false,
      code: 'invalid_request_body',
      message: `${ASSISTANT_ERROR_MESSAGES.invalidRequest}（question 上限 ${ASSISTANT_MAX_QUESTION_LENGTH} 字）`,
    };
  }
  return { ok: true, question, ...normalizeCredentials(body) };
}

/**
 * 提示词：只做解释、梳理与建议，不得编造事实，不得替代证据链评分。
 * user 消息只放用户问题本身，不拼接任何凭据。
 */
export function buildAssistantMessages(question) {
  const safeQuestion = typeof question === 'string' ? question.trim() : '';
  return [
    {
      role: 'system',
      content:
        '你是「循岗 EvidPath」的求职助手，只负责解释、梳理思路与给出可执行建议，不参与任何评分计算。' +
        '硬性约束：' +
        '1) 不得编造岗位、公司、时间或简历中不存在的事实；信息不足时先追问关键信息；' +
        '2) 涉及具体岗位的匹配分、决策档与证据链时，必须说明这些结论以产品内规则引擎的证据链为准，你只做解释；' +
        '3) 不承诺录用结果，不提供伪造经历、代写虚假材料等违规建议；' +
        '4) 用简体中文回答，条理清晰，控制在 300 字以内，不使用表格与复杂 Markdown；' +
        '5) 回答会被标注「AI 生成，仅供参考」，请据此保持严谨、可核验的表述。',
    },
    { role: 'user', content: safeQuestion },
  ];
}
