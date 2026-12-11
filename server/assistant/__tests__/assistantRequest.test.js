// S42 助手模型请求解析与提示词纯函数测试：node 环境，零触网。
// 覆盖：Base URL 端点拼装、凭据归一化与可配置判定、请求体校验、提示词的约束口径。
import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_DEFAULT_MODEL,
  ASSISTANT_MAX_API_KEY_LENGTH,
  ASSISTANT_MAX_QUESTION_LENGTH,
} from '../assistantConstants.js';
import {
  buildAssistantMessages,
  normalizeCredentials,
  parseAssistantChatRequest,
  resolveChatCompletionsUrl,
} from '../assistantRequest.js';

const VALID = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-test-not-a-real-key',
  model: 'deepseek-chat',
};

describe('resolveChatCompletionsUrl · Base URL 端点拼装', () => {
  it('仅域名时补 /chat/completions', () => {
    expect(resolveChatCompletionsUrl('https://api.openai.com')).toBe(
      'https://api.openai.com/chat/completions',
    );
  });

  it('带版本前缀并含尾部斜杠时去斜杠后拼接', () => {
    expect(resolveChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
  });

  it('用户直接粘贴完整端点时原样复用，不重复拼接', () => {
    expect(resolveChatCompletionsUrl('https://host.example/v1/chat/completions')).toBe(
      'https://host.example/v1/chat/completions',
    );
  });

  it('非 http/https、空串与非法 URL 一律返回 null（不出站）', () => {
    expect(resolveChatCompletionsUrl('ftp://host.example/v1')).toBeNull();
    expect(resolveChatCompletionsUrl('file:///etc/passwd')).toBeNull();
    expect(resolveChatCompletionsUrl('   ')).toBeNull();
    expect(resolveChatCompletionsUrl('not-a-url')).toBeNull();
    expect(resolveChatCompletionsUrl(undefined)).toBeNull();
  });

  it('超长 Base URL 返回 null', () => {
    expect(resolveChatCompletionsUrl(`https://host.example/${'a'.repeat(400)}`)).toBeNull();
  });
});

describe('normalizeCredentials · 可配置判定', () => {
  it('完整凭据判定为已配置，字段做去空白归一化', () => {
    const result = normalizeCredentials({
      baseUrl: '  https://api.deepseek.com/v1/  ',
      apiKey: '  sk-abc  ',
      model: '  deepseek-chat  ',
    });
    expect(result.configured).toBe(true);
    expect(result.baseUrl).toBe('https://api.deepseek.com/v1');
    expect(result.apiKey).toBe('sk-abc');
    expect(result.model).toBe('deepseek-chat');
  });

  it('缺 Key / 纯空白 Key 判定未配置', () => {
    expect(normalizeCredentials({ baseUrl: VALID.baseUrl, model: VALID.model }).configured).toBe(false);
    expect(normalizeCredentials({ ...VALID, apiKey: '   ' }).configured).toBe(false);
  });

  it('Key 超长判定未配置，不做静默截断', () => {
    const result = normalizeCredentials({ ...VALID, apiKey: 'k'.repeat(ASSISTANT_MAX_API_KEY_LENGTH + 1) });
    expect(result.configured).toBe(false);
  });

  it('非 http(s) Base URL 判定未配置', () => {
    expect(normalizeCredentials({ ...VALID, baseUrl: 'ftp://host/v1' }).configured).toBe(false);
  });

  it('模型名留空回落缺省模型名，仍判定已配置', () => {
    const result = normalizeCredentials({ ...VALID, model: '   ' });
    expect(result.configured).toBe(true);
    expect(result.model).toBe(ASSISTANT_DEFAULT_MODEL);
  });

  it('空对象安全：全部字段为空串且未配置', () => {
    expect(normalizeCredentials(undefined)).toEqual({
      baseUrl: '',
      apiKey: '',
      model: ASSISTANT_DEFAULT_MODEL,
      configured: false,
    });
  });
});

describe('parseAssistantChatRequest · 请求体校验', () => {
  it('合法请求返回归一化结果与 configured=true', () => {
    const parsed = parseAssistantChatRequest({ ...VALID, question: '  为什么这个岗位不匹配？  ' });
    expect(parsed.ok).toBe(true);
    expect(parsed.question).toBe('为什么这个岗位不匹配？');
    expect(parsed.configured).toBe(true);
  });

  it('问题为空/纯空白/缺失时返回 invalid_request_body 而非抛错', () => {
    for (const body of [{}, { question: '   ' }, { question: 123 }, undefined]) {
      const parsed = parseAssistantChatRequest(body);
      expect(parsed.ok).toBe(false);
      expect(parsed.code).toBe('invalid_request_body');
      expect(typeof parsed.message).toBe('string');
    }
  });

  it('问题超长返回 invalid_request_body', () => {
    const parsed = parseAssistantChatRequest({
      ...VALID,
      question: 'x'.repeat(ASSISTANT_MAX_QUESTION_LENGTH + 1),
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe('invalid_request_body');
  });

  it('只有问题没有凭据时 ok=true 但 configured=false（由前端回落既有路由）', () => {
    const parsed = parseAssistantChatRequest({ question: '帮我改改简历' });
    expect(parsed.ok).toBe(true);
    expect(parsed.configured).toBe(false);
  });
});

describe('buildAssistantMessages · 提示词约束', () => {
  const messages = buildAssistantMessages('  解释一下为什么不匹配  ');

  it('固定 system + user 两条消息，user 只放用户问题本身', () => {
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[1]).toEqual({ role: 'user', content: '解释一下为什么不匹配' });
  });

  it('system 明确只做解释与建议，评分以规则引擎证据链为准', () => {
    const system = messages[0].content;
    expect(system).toContain('不参与任何评分计算');
    expect(system).toContain('证据链');
    expect(system).toContain('不得编造');
  });

  it('提示词不携带任何凭据字段占位', () => {
    const serialized = JSON.stringify(messages);
    expect(serialized).not.toContain('apiKey');
    expect(serialized).not.toContain('Authorization');
    expect(serialized).not.toContain(VALID.apiKey);
  });
});
