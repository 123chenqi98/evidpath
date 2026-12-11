// S42 助手自填模型：设置归一化、可配置判定与 AI 回答消息（纯函数，node 环境可单测）。
// 纪律：
// 1. 本模块不触网、不读写存储、不引用 api，只做纯计算，供面板与编排层复用。
// 2. Key 只在归一化结果里流转：不写日志、不拼进任何文案；回答消息只带模型名与固定提示语。
// 3. AI 输出只做解释与建议，固定标注「AI 生成，仅供参考」，不参与任何评分计算。
import type { AssistantMessage, IntentRoute } from '@/types';

/** 回答卡固定标注：与任务书「AI 生成，仅供参考」口径一致 */
export const ASSISTANT_MODEL_NOTICE = 'AI 生成，仅供参考';

/** 默认模型服务：OpenAI 兼容协议，用户可整体替换 */
export const ASSISTANT_MODEL_DEFAULTS = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
} as const;

/** 字段上限：与服务端 assistantConstants 对齐，前端先挡一次减少无效请求 */
export const ASSISTANT_MODEL_LIMITS = {
  baseUrl: 300,
  model: 80,
  apiKey: 400,
} as const;

export interface AssistantModelSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** AI 回答卡片元信息：用于展示来源与「AI 生成」提示，不含任何凭据 */
export interface AssistantAnswerMeta {
  model: string;
  provider: string;
  notice: string;
}

/** 回答消息：沿用 AssistantMessage 形状，多带一个 ai 元信息字段 */
export type AssistantAnswerMessage = AssistantMessage & { ai: AssistantAnswerMeta };

export function createEmptyModelSettings(): AssistantModelSettings {
  return { baseUrl: '', apiKey: '', model: '' };
}

/** 归一化：去首尾空白、Base URL 去尾部斜杠；缺字段回落空串，非法类型一律视为空 */
export function normalizeModelSettings(
  raw: Partial<AssistantModelSettings> | null | undefined,
): AssistantModelSettings {
  return {
    baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : '',
    apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey.trim() : '',
    model: typeof raw?.model === 'string' ? raw.model.trim() : '',
  };
}

const HTTP_URL_PATTERN = /^https?:\/\/[^\s]+$/i;

/** 配置校验：返回中文错误文案，null 表示可用（不含 Key 的任何片段） */
export function validateModelSettings(
  raw: Partial<AssistantModelSettings> | null | undefined,
): string | null {
  const settings = normalizeModelSettings(raw);
  if (settings.baseUrl.length === 0) {
    return `请填写 Base URL，例如 ${ASSISTANT_MODEL_DEFAULTS.baseUrl}`;
  }
  if (settings.baseUrl.length > ASSISTANT_MODEL_LIMITS.baseUrl) {
    return `Base URL 超过 ${ASSISTANT_MODEL_LIMITS.baseUrl} 字符上限`;
  }
  if (!HTTP_URL_PATTERN.test(settings.baseUrl)) {
    return 'Base URL 需以 http:// 或 https:// 开头';
  }
  if (settings.model.length === 0) {
    return `请填写模型名，例如 ${ASSISTANT_MODEL_DEFAULTS.model}`;
  }
  if (settings.model.length > ASSISTANT_MODEL_LIMITS.model) {
    return `模型名超过 ${ASSISTANT_MODEL_LIMITS.model} 字符上限`;
  }
  if (settings.apiKey.length === 0) {
    return '请填写模型 API Key（只存本标签页 sessionStorage）';
  }
  if (settings.apiKey.length > ASSISTANT_MODEL_LIMITS.apiKey) {
    return `API Key 超过 ${ASSISTANT_MODEL_LIMITS.apiKey} 字符上限`;
  }
  return null;
}

export function isModelConfigured(
  raw: Partial<AssistantModelSettings> | null | undefined,
): boolean {
  return validateModelSettings(raw) === null;
}

/**
 * 是否走模型：只在「开放式问题」且已配置时启用，其余意图保持既有确定性链路。
 * - unknown：路由未识别，天然是开放式问题；
 * - resume：该分支不消费任何实体，若剔除「简历/解析/档案」等指令词后仍有自由文本
 *   （如「帮我改简历」），说明用户在提开放式需求；纯指令（如「解析简历」）仍走导航卡，
 *   避免把可识别指令改写成模型回答。
 * 评分/对比/进度/找岗位等数据指令一律不进模型，AI 不替代证据链。
 */
export function shouldUseModel(
  route: IntentRoute,
  settings: Partial<AssistantModelSettings> | null | undefined,
): boolean {
  if (!isModelConfigured(settings)) return false;
  if (route.intent === 'unknown') return true;
  return route.intent === 'resume' && route.entities.keyword.length > 0;
}

/** AI 回答消息工厂：id/时间由调用方注入，保持可重放 */
export function createAnswerMessage(
  answer: string,
  meta: AssistantAnswerMeta,
  id: string,
  now: number,
): AssistantAnswerMessage {
  return {
    id,
    role: 'assistant',
    kind: 'text',
    text: answer,
    createdAt: now,
    ai: { ...meta, notice: ASSISTANT_MODEL_NOTICE },
  };
}

/** 类型守卫：面板据此渲染「AI 生成，仅供参考」回答区 */
export function isAnswerMessage(message: AssistantMessage): message is AssistantAnswerMessage {
  return (message as AssistantAnswerMessage).ai !== undefined;
}
