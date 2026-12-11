// S42 助手模型路由测试：沿用 server/candidate/__tests__/profileRequest.test.js 的零依赖范式。
// 范式说明：项目无 supertest，路由级用例以子进程在临时端口拉起真实 Express，
// 另起一个 node:http 桩服务冒充 OpenAI 兼容模型端点；用 Node 全局 fetch 打 HTTP 请求。
// 安全断言：响应正文、桩服务收到的头部之外的日志、以及所有回执都不含用户 Key。
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
/** 与既有 profileRequest.test.js（43928）错开端口，避免 vitest 并行 worker 冲突 */
const API_PORT = 43952;
const STUB_PORT = 43951;
const DEAD_PORT = 43979;
const BASE = `http://127.0.0.1:${API_PORT}`;
const STUB_BASE = `http://127.0.0.1:${STUB_PORT}/v1`;

const USER_KEY = 'sk-route-test-user-key-9f8e7d';
const STUB_ANSWER = '先把项目指标补成可核验的数字，再谈复现路径。';

let server;
let stub;
let serverLogs = '';
const stubState = { calls: [] };

function postJson(url, body) {
  return fetch(`${BASE}${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function startStub() {
  stub = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      stubState.calls.push({ url: req.url, authorization: req.headers.authorization, body });
      if (body?.model === 'fail-model') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'stub_failure' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({ model: body?.model, choices: [{ message: { content: STUB_ANSWER } }] }),
      );
    });
  });
  return new Promise((resolve) => stub.listen(STUB_PORT, '127.0.0.1', resolve));
}

describe('路由级 · POST /api/assistant/chat', () => {
  beforeAll(async () => {
    await startStub();

    const env = { ...process.env, PORT: String(API_PORT) };
    // 剥离评分层 LLM 变量：本用例只验证助手路由，避免任何额外出站调用
    delete env.EVIDPATH_LLM_BASE_URL;
    delete env.EVIDPATH_LLM_API_KEY;
    delete env.EVIDPATH_LLM_MODEL;
    server = spawn(process.execPath, ['server/index.js'], {
      cwd: REPO_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stdout.on('data', (chunk) => {
      serverLogs += chunk;
    });
    server.stderr.on('data', (chunk) => {
      serverLogs += chunk;
    });

    const deadline = Date.now() + 10000;
    let healthy = false;
    while (Date.now() < deadline) {
      try {
        const probe = await fetch(`${BASE}/api/health`);
        if (probe.ok) {
          healthy = true;
          break;
        }
      } catch {
        // 服务尚未就绪，继续轮询
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!healthy) throw new Error(`临时测试服务启动失败：\n${serverLogs}`);
  }, 20000);

  beforeEach(() => {
    stubState.calls.length = 0;
  });

  afterAll(async () => {
    server?.kill('SIGTERM');
    // fetch 默认 keep-alive，先断开残留连接再关闭桩服务，避免 close 回调悬挂
    stub.closeAllConnections?.();
    await new Promise((resolve) => stub.close(resolve));
  });

  it('未带 Key：configured=false、item 为 null、HTTP 200 且不触达模型服务', async () => {
    const res = await postJson('/api/assistant/chat', { question: '帮我改简历' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.configured).toBe(false);
    expect(body.item).toBeNull();
    expect(body.degradeReason).toBe('assistant_not_configured');
    expect(stubState.calls).toHaveLength(0);
  });

  it('带 Key：转发到用户自填端点并原样透传回答，正文不回显 Key', async () => {
    const res = await postJson('/api/assistant/chat', {
      baseUrl: STUB_BASE,
      apiKey: USER_KEY,
      model: 'deepseek-chat',
      question: '解释一下为什么不匹配',
    });
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.configured).toBe(true);
    expect(body.degraded).toBe(false);
    expect(body.degradeReason).toBeNull();
    expect(body.item.answer).toBe(STUB_ANSWER);
    expect(body.item.model).toBe('deepseek-chat');
    expect(body.item.notice).toBe('AI 生成，仅供参考');

    // 响应正文（含信封所有字段）不得出现 Key
    expect(JSON.stringify(body)).not.toContain(USER_KEY);

    // 桩服务收到的凭据与问题：证明 Key 只作出站 Authorization 使用
    expect(stubState.calls).toHaveLength(1);
    expect(stubState.calls[0].url).toBe('/v1/chat/completions');
    expect(stubState.calls[0].authorization).toBe(`Bearer ${USER_KEY}`);
    expect(stubState.calls[0].body.messages[1].content).toBe('解释一下为什么不匹配');
    expect(stubState.calls[0].body.stream).toBe(false);
  });

  it('模型服务不可达：降级为 assistant_network_error，HTTP 仍 200', async () => {
    const res = await postJson('/api/assistant/chat', {
      baseUrl: `http://127.0.0.1:${DEAD_PORT}/v1`,
      apiKey: USER_KEY,
      model: 'deepseek-chat',
      question: '模拟一场面试',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.configured).toBe(true);
    expect(body.degraded).toBe(true);
    expect(body.degradeReason).toBe('assistant_network_error');
    expect(body.item).toBeNull();
    expect(typeof body.message).toBe('string');
    expect(JSON.stringify(body)).not.toContain(USER_KEY);
  });

  it('模型返回 5xx：降级为 assistant_http_error，不抛 500', async () => {
    const res = await postJson('/api/assistant/chat', {
      baseUrl: STUB_BASE,
      apiKey: USER_KEY,
      model: 'fail-model',
      question: '帮我解释证据链',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.degraded).toBe(true);
    expect(body.degradeReason).toBe('assistant_http_error');
    expect(body.message).toContain('500');
  });

  it('问题为空：400 + {error:{code,message}} 信封，非 500', async () => {
    const res = await postJson('/api/assistant/chat', {
      baseUrl: STUB_BASE,
      apiKey: USER_KEY,
      model: 'deepseek-chat',
      question: '   ',
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('invalid_request_body');
    expect(typeof body.error.message).toBe('string');
  });

  it('全流程结束后：服务端日志不含用户 Key，服务仍健康', async () => {
    const health = await fetch(`${BASE}/api/health`);
    expect(health.status).toBe(200);
    expect(serverLogs).not.toContain(USER_KEY);
    expect(serverLogs).not.toContain('Bearer ');
  });
});
