// S42 助手模型客户端：OpenAI 兼容 chat/completions，Node 内置 fetch，零新增依赖。
// 纪律：
// 1. Key 只作为本次请求的 Authorization 头使用；不写盘、不打印、不进入任何返回值。
// 2. 15s 超时；超时/HTTP 错误/网络错误/载荷异常一律转为 {ok:false, code, message}，绝不抛给路由层。
// 3. 出站请求固定 stream:false（不接 SSE/WebSocket），一次请求一次响应。
import {
  ASSISTANT_AI_NOTICE,
  ASSISTANT_DEGRADE_REASONS,
  ASSISTANT_ERROR_MESSAGES,
  ASSISTANT_MAX_ANSWER_LENGTH,
  ASSISTANT_TIMEOUT_MS,
} from './assistantConstants.js';
import { buildAssistantMessages, resolveChatCompletionsUrl } from './assistantRequest.js';

/**
 * 单次模型问答。
 * @param {{baseUrl: string, apiKey: string, model: string, question: string,
 *          fetchImpl?: Function, timeoutMs?: number, now?: () => string}} input
 * @returns {Promise<{ok: true, item: {answer: string, model: string, generatedAt: string, notice: string}}
 *          | {ok: false, code: string, message: string}>}
 */
export async function requestAssistantReply({
  baseUrl,
  apiKey,
  model,
  question,
  fetchImpl = globalThis.fetch,
  timeoutMs = ASSISTANT_TIMEOUT_MS,
  now = () => new Date().toISOString(),
}) {
  const endpoint = resolveChatCompletionsUrl(baseUrl);
  if (!endpoint || typeof apiKey !== 'string' || apiKey.length === 0) {
    return {
      ok: false,
      code: ASSISTANT_DEGRADE_REASONS.notConfigured,
      message: ASSISTANT_ERROR_MESSAGES.notConfigured,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: buildAssistantMessages(question),
        temperature: 0.3,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        code: ASSISTANT_DEGRADE_REASONS.httpError,
        // 只回状态码，不回请求头与凭据
        message: `${ASSISTANT_ERROR_MESSAGES.httpError}（HTTP ${res.status}）`,
      };
    }

    let payload;
    try {
      payload = await res.json();
    } catch {
      return {
        ok: false,
        code: ASSISTANT_DEGRADE_REASONS.badPayload,
        message: ASSISTANT_ERROR_MESSAGES.badPayload,
      };
    }

    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
      return {
        ok: false,
        code: ASSISTANT_DEGRADE_REASONS.badPayload,
        message: ASSISTANT_ERROR_MESSAGES.badPayload,
      };
    }

    const echoModel = typeof payload?.model === 'string' ? payload.model.slice(0, 80) : model;
    return {
      ok: true,
      item: {
        answer: content.trim().slice(0, ASSISTANT_MAX_ANSWER_LENGTH),
        model: echoModel,
        generatedAt: now(),
        notice: ASSISTANT_AI_NOTICE,
      },
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        code: ASSISTANT_DEGRADE_REASONS.timeout,
        message: ASSISTANT_ERROR_MESSAGES.timeout,
      };
    }
    return {
      ok: false,
      code: ASSISTANT_DEGRADE_REASONS.networkError,
      message: ASSISTANT_ERROR_MESSAGES.networkError,
    };
  } finally {
    clearTimeout(timer);
  }
}
