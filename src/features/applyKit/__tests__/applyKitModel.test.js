// S21 网申助手纯逻辑测试：node 环境、无 React 渲染、不触网不碰 storage；
// 沿用 resumeGapModel.test.js 的 .js + vitest 显式 import 写法，相对路径引入被测模块。
import { describe, expect, it } from 'vitest';
import {
  APPLY_GUIDE_STEPS,
  PLUGIN_STORE_LINKS,
  buildCopyFields,
  buildFullProfileText,
} from '../applyKitModel';

// ---- 合成数据工厂：字段齐全的基线档案，各用例按需要 override ----
function candidate(overrides = {}) {
  return {
    id: 'CAND-001',
    name: '李明',
    education: '本科',
    cohort: '2027 届',
    targetDirections: ['数据分析', 'AI 数据分析'],
    preferredCities: ['杭州', '上海'],
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '实习',
        name: '杭州云帆零售科技（虚构）',
        role: '数据分析实习生',
        period: '2026.06–2026.09',
        description: '负责经营日报与促销复盘',
        metrics: ['日报取数从 4 小时压缩至 20 分钟', '看板覆盖 120 家门店'],
      },
    ],
    source: { isFictional: true, label: '虚构候选人档案种子' },
    ...overrides,
  };
}

describe('buildCopyFields 字段顺序与基础映射', () => {
  it('七类基础字段按固定顺序排列且 key 稳定，经历后缀 experience-N', () => {
    const fields = buildCopyFields(candidate());

    expect(fields.map((field) => field.key)).toEqual([
      'name',
      'education',
      'cohort',
      'targetDirections',
      'preferredCities',
      'skills',
      'experience-0',
    ]);
    expect(fields.map((field) => field.label)).toEqual([
      '姓名',
      '学历',
      '毕业届别',
      '目标方向',
      '偏好城市',
      '技能清单',
      '经历1｜实习·杭州云帆零售科技（虚构）',
    ]);
  });

  it('基础字符串字段 trim 后原值映射', () => {
    const fields = buildCopyFields(
      candidate({ name: '  李明  ', education: ' 本科', cohort: '2027 届 ' }),
    );

    expect(fields[0]).toEqual({ key: 'name', label: '姓名', value: '李明' });
    expect(fields[1].value).toBe('本科');
    expect(fields[2].value).toBe('2027 届');
  });

  it('targetDirections 按「、」拼接', () => {
    const fields = buildCopyFields(candidate({ targetDirections: ['数据分析', 'AI 数据分析'] }));
    expect(fields[3].value).toBe('数据分析、AI 数据分析');
  });

  it('preferredCities 按「、」拼接', () => {
    const fields = buildCopyFields(candidate({ preferredCities: ['杭州', '上海', '深圳'] }));
    expect(fields[4].value).toBe('杭州、上海、深圳');
  });

  it('skills 按「、」拼接并剔除元素首尾空白', () => {
    const fields = buildCopyFields(candidate({ skills: [' SQL ', 'Python'] }));
    expect(fields[5].value).toBe('SQL、Python');
  });

  it('空数组字段 value 为空字符串（组件据此禁用复制按钮）', () => {
    const fields = buildCopyFields(
      candidate({ targetDirections: [], preferredCities: [], skills: [] }),
    );

    expect(fields[3].value).toBe('');
    expect(fields[4].value).toBe('');
    expect(fields[5].value).toBe('');
  });
});

describe('buildCopyFields 经历映射', () => {
  it('经历 label 格式为「经历N｜kind·name」', () => {
    const fields = buildCopyFields(candidate());
    expect(fields[6].label).toBe('经历1｜实习·杭州云帆零售科技（虚构）');
  });

  it('经历 value 多行拼装：role·period 首行、description 次行、metrics 逐行带前缀', () => {
    const fields = buildCopyFields(candidate());

    expect(fields[6].value).toBe(
      [
        '数据分析实习生 · 2026.06–2026.09',
        '负责经营日报与促销复盘',
        '量化指标：日报取数从 4 小时压缩至 20 分钟',
        '量化指标：看板覆盖 120 家门店',
      ].join('\n'),
    );
  });

  it('经历缺项跳行：无 description/metrics 时只保留 role·period，全空时 value 为空串', () => {
    const partial = candidate({
      experiences: [
        { kind: '项目', name: '空壳项目', role: '', period: '', description: '', metrics: [] },
        {
          kind: '竞赛',
          name: '晨星杯',
          role: '组长',
          period: '2025.10–2025.12',
          description: '',
          metrics: ['复购率提升 3.2 个百分点'],
        },
      ],
    });

    const fields = buildCopyFields(partial);
    expect(fields[6].label).toBe('经历1｜项目·空壳项目');
    expect(fields[6].value).toBe('');
    expect(fields[7].value).toBe(
      ['组长 · 2025.10–2025.12', '量化指标：复购率提升 3.2 个百分点'].join('\n'),
    );
  });

  it('多经历时 key 依次为 experience-0/1/…且顺序与入参一致', () => {
    const fields = buildCopyFields(
      candidate({
        experiences: [
          { kind: '实习', name: '甲', role: '', period: '', description: '', metrics: [] },
          { kind: '项目', name: '乙', role: '', period: '', description: '', metrics: [] },
          { kind: '竞赛', name: '丙', role: '', period: '', description: '', metrics: [] },
        ],
      }),
    );

    const experienceFields = fields.filter((field) => field.key.startsWith('experience-'));
    expect(experienceFields.map((field) => field.key)).toEqual([
      'experience-0',
      'experience-1',
      'experience-2',
    ]);
    expect(experienceFields.map((field) => field.label)).toEqual([
      '经历1｜实习·甲',
      '经历2｜项目·乙',
      '经历3｜竞赛·丙',
    ]);
  });
});

describe('buildCopyFields 安全兜底与不可变性', () => {
  it('null/undefined 入参不抛错，输出不含 undefined/null 字样', () => {
    const fromNull = buildCopyFields(null);
    const fromUndefined = buildCopyFields(undefined);

    for (const fields of [fromNull, fromUndefined]) {
      expect(fields).toHaveLength(6);
      expect(fields.every((field) => field.value === '')).toBe(true);
      const serialized = JSON.stringify(fields);
      expect(serialized).not.toContain('undefined');
      expect(serialized).not.toContain('null');
    }
  });

  it('结构残缺（空对象/数组字段为 null/经历项为 null）不抛错且无 undefined/null 字样', () => {
    const broken = candidate({
      name: undefined,
      targetDirections: null,
      preferredCities: 'not-an-array',
      skills: null,
      experiences: [null, { kind: '校园', name: '数据部' }],
    });

    const fields = buildCopyFields(broken);
    expect(fields[0].value).toBe('');
    expect(fields[3].value).toBe('');
    expect(fields[4].value).toBe('');
    expect(fields[5].value).toBe('');
    expect(fields[6].value).toBe('');
    expect(fields[7].label).toBe('经历2｜校园·数据部');
    const serialized = JSON.stringify(fields);
    expect(serialized).not.toContain('undefined');
    expect(serialized).not.toContain('null');
  });

  it('不可变性：调用后入参及其嵌套数组引用与内容不变', () => {
    const profile = candidate();
    const snapshot = JSON.stringify(profile);
    const directionsRef = profile.targetDirections;
    const experiencesRef = profile.experiences;
    const metricsRef = profile.experiences[0].metrics;

    buildCopyFields(profile);
    buildFullProfileText(buildCopyFields(profile));

    expect(JSON.stringify(profile)).toBe(snapshot);
    expect(profile.targetDirections).toBe(directionsRef);
    expect(profile.experiences).toBe(experiencesRef);
    expect(profile.experiences[0].metrics).toBe(metricsRef);
  });
});

describe('buildFullProfileText 全文拼装', () => {
  it('每行「标签：值」、跳过空字段，多行值保留换行', () => {
    const fields = buildCopyFields(
      candidate({ preferredCities: [], skills: ['SQL', 'Python'] }),
    );

    const text = buildFullProfileText(fields);
    const lines = text.split('\n');
    expect(lines[0]).toBe('姓名：李明');
    expect(lines).toContain('学历：本科');
    expect(lines).toContain('技能清单：SQL、Python');
    expect(lines.some((line) => line.startsWith('偏好城市：'))).toBe(false);
    // 经历多行值内嵌换行仍保留
    expect(text).toContain('量化指标：看板覆盖 120 家门店');
  });

  it('空入参返回空字符串', () => {
    expect(buildFullProfileText([])).toBe('');
    expect(buildFullProfileText(undefined)).toBe('');
  });
});

describe('模块固定常量', () => {
  it('PLUGIN_STORE_LINKS 恰两条、均 https、host 白名单正确且 URL 与契约逐字一致', () => {
    expect(PLUGIN_STORE_LINKS).toHaveLength(2);
    expect(PLUGIN_STORE_LINKS.map((link) => link.url)).toEqual([
      'https://chromewebstore.google.com/search/autofill?hl=zh-CN',
      'https://microsoftedge.microsoft.com/addons/search/autofill?hl=zh-cn',
    ]);

    const allowedHosts = ['chromewebstore.google.com', 'microsoftedge.microsoft.com'];
    for (const link of PLUGIN_STORE_LINKS) {
      expect(link.url.startsWith('https://')).toBe(true);
      const url = new URL(link.url);
      expect(allowedHosts).toContain(url.host);
      expect(link.key.trim()).not.toBe('');
      expect(link.label.trim()).not.toBe('');
      expect(link.hint.trim()).not.toBe('');
    }
  });

  it('APPLY_GUIDE_STEPS 非空、五步顺序稳定、title/desc 均为非空字符串', () => {
    expect(APPLY_GUIDE_STEPS.length).toBeGreaterThanOrEqual(4);
    expect(APPLY_GUIDE_STEPS.map((step) => step.title)).toEqual([
      '安装自动填充扩展',
      '在网申表单页配置并识别字段',
      '回到本页一键复制档案字段',
      '粘贴或交由扩展填充',
      '提交前逐项核对',
    ]);
    for (const step of APPLY_GUIDE_STEPS) {
      expect(typeof step.title).toBe('string');
      expect(typeof step.desc).toBe('string');
      expect(step.title.trim()).not.toBe('');
      expect(step.desc.trim()).not.toBe('');
    }
  });
});
