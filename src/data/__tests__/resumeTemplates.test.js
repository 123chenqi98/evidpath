// S60 简历模板与工具内容模块测试：纯数据完整性 + 方向筛选纯函数 + 外链白名单。
// node 环境、不触网、不渲染组件；与 applyKitModel.test.js 同一套 .js + vitest 写法。
import { describe, expect, it } from 'vitest';
import {
  RESUME_TEMPLATES,
  RESUME_TOOLS,
  filterResumeTemplates,
} from '../resumeTemplates';

const DIRECTIONS = ['data', 'product', 'engineering', 'general'];
const REQUIRED_MODULES = ['教育背景', '实习经历', '项目经历', '技能清单'];

describe('RESUME_TEMPLATES 四类方向模板', () => {
  it('恰 4 份模板且每类方向各一份，id 唯一', () => {
    expect(RESUME_TEMPLATES).toHaveLength(4);
    expect(RESUME_TEMPLATES.map((template) => template.direction)).toEqual(DIRECTIONS);
    expect(new Set(RESUME_TEMPLATES.map((template) => template.id)).size).toBe(4);
  });

  it('每份模板的名称、适用人群、方向中文名均为非空字符串', () => {
    for (const template of RESUME_TEMPLATES) {
      for (const field of ['id', 'directionLabel', 'name', 'audience']) {
        expect(typeof template[field]).toBe('string');
        expect(template[field].trim()).not.toBe('');
      }
    }
  });

  it('每份模板都包含教育 / 实习 / 项目 / 技能四个必备板块', () => {
    for (const template of RESUME_TEMPLATES) {
      expect(template.modules).toHaveLength(4);
      expect([...template.modules].sort()).toEqual([...REQUIRED_MODULES].sort());
    }
  });

  it('每类方向都有关键词，用于按档案目标方向匹配', () => {
    for (const template of RESUME_TEMPLATES) {
      expect(template.keywords.length).toBeGreaterThan(0);
      for (const keyword of template.keywords) {
        expect(keyword.trim()).not.toBe('');
      }
    }
  });
});

describe('RESUME_TOOLS 新手制作工具', () => {
  it('至少 3 个真实入口，名称与说明非空、id 唯一', () => {
    expect(RESUME_TOOLS.length).toBeGreaterThanOrEqual(3);
    expect(new Set(RESUME_TOOLS.map((tool) => tool.id)).size).toBe(RESUME_TOOLS.length);

    for (const tool of RESUME_TOOLS) {
      expect(tool.name.trim()).not.toBe('');
      expect(tool.note.trim()).not.toBe('');
    }
  });

  it('全部为 https 官方入口，host 落在白名单内（禁止杜撰链接）', () => {
    const allowedHosts = ['www.qmjianli.com', 'www.wondercv.com', 'www.canva.cn'];
    for (const tool of RESUME_TOOLS) {
      expect(tool.url.startsWith('https://')).toBe(true);
      expect(allowedHosts).toContain(new URL(tool.url).host);
    }
  });
});

describe('filterResumeTemplates 方向筛选', () => {
  it('空串 / null / undefined / 「全部」返回全部模板', () => {
    for (const input of ['', '   ', null, undefined, '全部']) {
      expect(filterResumeTemplates(input)).toHaveLength(4);
    }
  });

  it('方向键与方向中文名精确命中对应模板', () => {
    expect(filterResumeTemplates('data').map((template) => template.id)).toEqual(['tpl-data']);
    expect(filterResumeTemplates('产品运营').map((template) => template.id)).toEqual([
      'tpl-product',
    ]);
    expect(filterResumeTemplates('技术研发').map((template) => template.id)).toEqual([
      'tpl-engineering',
    ]);
    expect(filterResumeTemplates('通用校招').map((template) => template.id)).toEqual([
      'tpl-general',
    ]);
  });

  it('档案里的复合方向文案按关键词包含匹配（如「AI 数据分析」「前端开发」）', () => {
    expect(filterResumeTemplates('AI 数据分析').map((template) => template.id)).toEqual([
      'tpl-data',
    ]);
    expect(filterResumeTemplates('前端开发').map((template) => template.id)).toEqual([
      'tpl-engineering',
    ]);
  });

  it('未知方向回退全部模板，绝不返回空列表', () => {
    expect(filterResumeTemplates('航天器维修')).toHaveLength(4);
  });

  it('返回新数组：调用方修改不污染模块常量', () => {
    const all = filterResumeTemplates(null);
    all.pop();
    expect(all).toHaveLength(3);
    expect(RESUME_TEMPLATES).toHaveLength(4);

    const matched = filterResumeTemplates('data');
    matched.push(RESUME_TEMPLATES[1]);
    expect(RESUME_TEMPLATES).toHaveLength(4);
  });
});
