// S42 助手模型纯函数测试：node 环境，零触网、零存储。
// 覆盖：设置归一化/校验、可配置判定、模型启用条件（只接管开放式问题）、回答消息工厂与类型守卫。
import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_MODEL_DEFAULTS,
  ASSISTANT_MODEL_LIMITS,
  ASSISTANT_MODEL_NOTICE,
  createAnswerMessage,
  createEmptyModelSettings,
  isAnswerMessage,
  isModelConfigured,
  normalizeModelSettings,
  shouldUseModel,
  validateModelSettings,
} from '../assistantModel';
import { routeIntent } from '../intentRouter';
import { createAssistantTextMessage } from '../assistantReducer';

const VALID = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-front-test-key',
  model: 'deepseek-chat',
};

const ANSWER_META = {
  model: 'deepseek-chat',
  provider: '用户自填模型 Key',
  notice: ASSISTANT_MODEL_NOTICE,
};

describe('normalizeModelSettings · 归一化', () => {
  it('去首尾空白并去掉 Base URL 尾部斜杠', () => {
    expect(
      normalizeModelSettings({
        baseUrl: '  https://api.deepseek.com/v1///  ',
        apiKey: '  sk-abc  ',
        model: '  deepseek-chat  ',
      }),
    ).toEqual({ baseUrl: 'https://api.deepseek.com/v1', apiKey: 'sk-abc', model: 'deepseek-chat' });
  });

  it('空值/缺字段/错误类型一律回落空串，不抛错', () => {
    expect(normalizeModelSettings(undefined)).toEqual(createEmptyModelSettings());
    expect(normalizeModelSettings(null)).toEqual({ baseUrl: '', apiKey: '', model: '' });
    expect(normalizeModelSettings({ baseUrl: 123, apiKey: null, model: [] })).toEqual({
      baseUrl: '',
      apiKey: '',
      model: '',
    });
  });
});

describe('validateModelSettings / isModelConfigured · 配置校验', () => {
  it('完整配置通过校验', () => {
    expect(validateModelSettings(VALID)).toBeNull();
    expect(isModelConfigured(VALID)).toBe(true);
  });

  it('逐项缺失给出对应中文提示', () => {
    expect(validateModelSettings({ ...VALID, baseUrl: '' })).toContain('Base URL');
    expect(validateModelSettings({ ...VALID, model: '' })).toContain('模型名');
    expect(validateModelSettings({ ...VALID, apiKey: '' })).toContain('API Key');
  });

  it('Base URL 必须 http(s) 开头', () => {
    expect(validateModelSettings({ ...VALID, baseUrl: 'ftp://host/v1' })).toContain('http');
    expect(validateModelSettings({ ...VALID, baseUrl: 'api.deepseek.com' })).toContain('http');
  });

  it('超长字段被拒绝', () => {
    expect(
      validateModelSettings({ ...VALID, baseUrl: `https://h/${'a'.repeat(ASSISTANT_MODEL_LIMITS.baseUrl)}` }),
    ).toContain('Base URL');
    expect(
      validateModelSettings({ ...VALID, model: 'm'.repeat(ASSISTANT_MODEL_LIMITS.model + 1) }),
    ).toContain('模型名');
    expect(
      validateModelSettings({ ...VALID, apiKey: 'k'.repeat(ASSISTANT_MODEL_LIMITS.apiKey + 1) }),
    ).toContain('API Key');
  });

  it('错误文案不含 Key 片段', () => {
    const messages = [
      validateModelSettings({ ...VALID, baseUrl: 'ftp://host/v1' }),
      validateModelSettings({ ...VALID, apiKey: 'k'.repeat(ASSISTANT_MODEL_LIMITS.apiKey + 1) }),
    ];
    for (const message of messages) {
      expect(message).not.toContain(VALID.apiKey);
      expect(message).not.toContain('sk-');
    }
  });
});

describe('shouldUseModel · 只接管开放式问题', () => {
  it('unknown + 已配置 → 走模型', () => {
    expect(shouldUseModel(routeIntent('我该怎么准备秋招？'), VALID)).toBe(true);
    expect(shouldUseModel(routeIntent('AI 模拟面试'), VALID)).toBe(true);
  });

  it('unknown + 未配置 → 走既有意图路由', () => {
    expect(shouldUseModel(routeIntent('我该怎么准备秋招？'), createEmptyModelSettings())).toBe(false);
    expect(shouldUseModel(routeIntent('我该怎么准备秋招？'), null)).toBe(false);
  });

  it('已配置但意图可识别时，一律保持既有确定性链路（AI 不替代证据链）', () => {
    for (const text of ['帮助', '找岗位 数据分析', 'JOB-001 匹配评分', '对比 JOB-001 JOB-002', '查投递进度']) {
      expect(shouldUseModel(routeIntent(text), VALID)).toBe(false);
    }
  });

  it('简历类纯指令（剔除指令词后无自由文本）仍走导航卡', () => {
    expect(shouldUseModel(routeIntent('解析简历'), VALID)).toBe(false);
    expect(shouldUseModel(routeIntent('简历档案'), VALID)).toBe(false);
  });

  it('简历类开放式提问（仍有自由文本）交给模型，如「帮我改简历」', () => {
    expect(shouldUseModel(routeIntent('帮我改简历'), VALID)).toBe(true);
    expect(shouldUseModel(routeIntent('怎么优化简历里的项目描述'), VALID)).toBe(true);
    // 未配置时同一句话仍走既有导航卡
    expect(shouldUseModel(routeIntent('帮我改简历'), createEmptyModelSettings())).toBe(false);
  });

  it('领域词命中（含「分析/进度」）不会被模型接管', () => {
    expect(shouldUseModel(routeIntent('帮我分析简历'), VALID)).toBe(false);
    expect(shouldUseModel(routeIntent('投递进度怎么样了'), VALID)).toBe(false);
  });
});

describe('createAnswerMessage / isAnswerMessage · 回答消息', () => {
  it('消息带固定标注与来源元信息，id/时间由调用方注入', () => {
    const message = createAnswerMessage('建议先补齐指标。', ANSWER_META, 'm-1', 1000);
    expect(message).toMatchObject({
      id: 'm-1',
      role: 'assistant',
      kind: 'text',
      text: '建议先补齐指标。',
      createdAt: 1000,
    });
    expect(message.ai.notice).toBe(ASSISTANT_MODEL_NOTICE);
    expect(message.ai.provider).toBe('用户自填模型 Key');
    expect(message.ai.model).toBe('deepseek-chat');
  });

  it('元信息强制使用固定提示语，调用方传入的 notice 不被采纳', () => {
    const message = createAnswerMessage('答复', { ...ANSWER_META, notice: '自定义标注' }, 'm-2', 1);
    expect(message.ai.notice).toBe(ASSISTANT_MODEL_NOTICE);
  });

  it('消息体不携带 Key 字段', () => {
    const message = createAnswerMessage('答复', ANSWER_META, 'm-3', 1);
    expect(Object.keys(message.ai)).toEqual(['model', 'provider', 'notice']);
    expect(JSON.stringify(message)).not.toContain('sk-');
  });

  it('类型守卫只对模型回答为真，普通文本消息为假', () => {
    expect(isAnswerMessage(createAnswerMessage('答复', ANSWER_META, 'm-4', 1))).toBe(true);
    expect(isAnswerMessage(createAssistantTextMessage('普通文本', 'm-5', 1))).toBe(false);
  });
});

describe('默认值常量', () => {
  it('默认 Base URL 与模型名为可用的 OpenAI 兼容组合', () => {
    expect(ASSISTANT_MODEL_DEFAULTS.baseUrl.startsWith('https://')).toBe(true);
    expect(ASSISTANT_MODEL_DEFAULTS.model.length).toBeGreaterThan(0);
  });
});
