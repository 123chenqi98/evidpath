// S42 助手模型客户端测试：注入假 fetch，零真实网络、零等待。
// 覆盖：成功路径的出站契约、HTTP/载荷/网络/超时四类降级、以及「Key 不出现在任何返回值」。
import { describe, expect, it, vi } from 'vitest';
import {
  ASSISTANT_AI_NOTICE,
  ASSISTANT_DEGRADE_REASONS,
} from '../assistantConstants.js';
import { requestAssistantReply } from '../assistantClient.js';

const KEY = 'sk-unit-test-secret-value';
const BASE_INPUT = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: KEY,
  model: 'deepseek-chat',
  question: '帮我解释为什么这个岗位不匹配',
};

function okFetch(content = '  先把项目指标写清楚。  ', model = 'deepseek-chat') {
  return vi.fn(async () =>
    new Response(JSON.stringify({ model, choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('requestAssistantReply · 成功路径', () => {
  it('按 OpenAI 兼容协议出站：端点、Bearer、模型与消息体均正确', async () => {
    const fetchImpl = okFetch();
    const result = await requestAssistantReply({
      ...BASE_INPUT,
      fetchImpl,
      now: () => '2026-01-01T00:00:00.000Z',
    });

    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(init.body);
    expect(body.model).toBe('deepseek-chat');
    expect(body.stream).toBe(false);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[1].content).toBe(BASE_INPUT.question);
  });

  it('回答去首尾空白，附固定「AI 生成」标注与注入时间戳', async () => {
    const result = await requestAssistantReply({
      ...BASE_INPUT,
      fetchImpl: okFetch(),
      now: () => '2026-01-01T00:00:00.000Z',
    });
    expect(result.item.answer).toBe('先把项目指标写清楚。');
    expect(result.item.model).toBe('deepseek-chat');
    expect(result.item.notice).toBe(ASSISTANT_AI_NOTICE);
    expect(result.item.generatedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('requestAssistantReply · 降级路径（绝不向上抛）', () => {
  it('HTTP 非 2xx 降级为 assistant_http_error 并带状态码', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 401 }));
    const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ASSISTANT_DEGRADE_REASONS.httpError);
    expect(result.message).toContain('401');
  });

  it('响应不是 JSON 时降级为 assistant_bad_payload', async () => {
    const fetchImpl = vi.fn(async () => new Response('<html>not json</html>', { status: 200 }));
    const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl });
    expect(result.code).toBe(ASSISTANT_DEGRADE_REASONS.badPayload);
  });

  it('choices 缺失或 content 为空时降级为 assistant_bad_payload', async () => {
    for (const payload of [{}, { choices: [] }, { choices: [{ message: { content: '   ' } }] }]) {
      const fetchImpl = vi.fn(async () =>
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl });
      expect(result.ok).toBe(false);
      expect(result.code).toBe(ASSISTANT_DEGRADE_REASONS.badPayload);
    }
  });

  it('网络异常降级为 assistant_network_error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl });
    expect(result.code).toBe(ASSISTANT_DEGRADE_REASONS.networkError);
  });

  it('超时（abort）降级为 assistant_timeout，且 15s 上限可注入加速验证', async () => {
    const fetchImpl = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl, timeoutMs: 30 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(ASSISTANT_DEGRADE_REASONS.timeout);
  });

  it('缺 Key 或非法 Base URL 直接判定未配置且不出站', async () => {
    const fetchImpl = vi.fn();
    const noKey = await requestAssistantReply({ ...BASE_INPUT, apiKey: '', fetchImpl });
    const badUrl = await requestAssistantReply({ ...BASE_INPUT, baseUrl: 'ftp://host', fetchImpl });
    expect(noKey.code).toBe(ASSISTANT_DEGRADE_REASONS.notConfigured);
    expect(badUrl.code).toBe(ASSISTANT_DEGRADE_REASONS.notConfigured);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('Key 不泄漏', () => {
  it('成功与各类降级返回值序列化后均不含 Key', async () => {
    const scenarios = [
      okFetch(),
      vi.fn(async () => new Response('{}', { status: 401 })),
      vi.fn(async () => new Response('<html>', { status: 200 })),
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    ];
    for (const fetchImpl of scenarios) {
      const result = await requestAssistantReply({ ...BASE_INPUT, fetchImpl });
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });
});
