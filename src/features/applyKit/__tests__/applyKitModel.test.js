// S60 网申助手纯逻辑测试：四节点链路数据（骨架 + 品牌文案）与档案完善度判定。
// node 环境、无 React 渲染、不触网不碰 storage；沿用既有 .js + vitest 显式 import 写法。
import { describe, expect, it } from 'vitest';
import {
  APPLY_BRANDS,
  buildProfileCompleteness,
  getApplyBrand,
} from '../applyKitModel';

// ---- 合成数据工厂：字段齐全的基线档案，各用例按需要 override ----
function candidate(overrides = {}) {
  return {
    id: 'CAND-LOCAL-001',
    name: '李明',
    education: '本科',
    cohort: '2027 届',
    targetDirections: ['数据分析'],
    preferredCities: ['杭州'],
    skills: ['SQL', 'Python'],
    experiences: [
      {
        kind: '实习',
        name: '云帆零售科技',
        role: '数据分析实习生',
        period: '2026.06–2026.09',
        description: '负责经营日报与促销复盘',
        metrics: ['日报取数从 4 小时压缩至 20 分钟'],
      },
    ],
    source: { isFictional: false, label: '已校对的上传简历' },
    ...overrides,
  };
}

const CHAIN_KEYS = ['install', 'open', 'trigger', 'review'];
const CHAIN_TITLES = ['安装扩展', '打开招聘官网', '唤起扩展识别字段', '核对并提交'];
const CHAIN_ILLUSTRATIONS = ['extension', 'browser', 'fields', 'submit'];

describe('APPLY_BRANDS · 四节点链路骨架', () => {
  it('两品牌各恰 4 个节点，key 与标题顺序固定', () => {
    for (const brand of APPLY_BRANDS) {
      expect(brand.chain).toHaveLength(4);
      expect(brand.chain.map((node) => node.key)).toEqual(CHAIN_KEYS);
      expect(brand.chain.map((node) => node.title)).toEqual(CHAIN_TITLES);
    }
  });

  it('四个节点各配一张内联示意图，键顺序固定且互不重复', () => {
    for (const brand of APPLY_BRANDS) {
      const illustrations = brand.chain.map((node) => node.illustration);
      expect(illustrations).toEqual(CHAIN_ILLUSTRATIONS);
      expect(new Set(illustrations).size).toBe(4);
    }
  });

  it('每个节点都有非空的动作说明与「这一步你会看到」预期', () => {
    for (const brand of APPLY_BRANDS) {
      for (const node of brand.chain) {
        expect(typeof node.desc).toBe('string');
        expect(typeof node.expect).toBe('string');
        expect(node.desc.trim()).not.toBe('');
        expect(node.expect.trim()).not.toBe('');
      }
    }
  });

  it('品牌切换会真正更换链路文案：同 key 节点的 desc 与 expect 两品牌互不相同，且各带自家品牌名', () => {
    const nowcoder = getApplyBrand('nowcoder');
    const nextoffer = getApplyBrand('nextoffer');

    nowcoder.chain.forEach((node, index) => {
      const other = nextoffer.chain[index];
      expect(node.desc).not.toBe(other.desc);
      expect(node.expect).not.toBe(other.expect);
    });

    expect(nowcoder.chain[0].desc).toContain('牛客');
    expect(nextoffer.chain[0].desc).toContain('NextOffer');
  });
});

describe('APPLY_BRANDS · 品牌卡与官方入口常量', () => {
  it('恰 2 条且 key 顺序固定为 nowcoder 在前，品牌卡文案均为非空 trim 字符串', () => {
    expect(APPLY_BRANDS).toHaveLength(2);
    expect(APPLY_BRANDS.map((brand) => brand.key)).toEqual(['nowcoder', 'nextoffer']);

    for (const brand of APPLY_BRANDS) {
      for (const field of ['name', 'shortName', 'cardHint', 'storeUrl', 'introUrl', 'storeHint', 'introHint']) {
        expect(typeof brand[field]).toBe('string');
        expect(brand[field].trim()).not.toBe('');
      }
    }
  });

  it('四条 URL 与既有官方入口逐字相等、均 https，且 host 落在白名单内', () => {
    const nowcoder = getApplyBrand('nowcoder');
    const nextoffer = getApplyBrand('nextoffer');

    expect(nowcoder.storeUrl).toBe(
      'https://chromewebstore.google.com/detail/jmejcdhpfajaoooiimlhlfojljblkeni',
    );
    expect(nowcoder.introUrl).toBe('https://www.nowcoder.com/my/resume-plugin-intro');
    expect(nextoffer.storeUrl).toBe(
      'https://chromewebstore.google.com/detail/nextoffer-%E7%BD%91%E7%94%B3%E4%B8%80%E9%94%AE%E5%A1%AB%E8%A1%A8/lnmfampebafdeamnbheiklcnbnapnjhb',
    );
    expect(nextoffer.introUrl).toBe('https://www.nextoffer.net/apply');

    const allowedHosts = [
      'chromewebstore.google.com',
      'www.nowcoder.com',
      'www.nextoffer.net',
    ];
    for (const brand of APPLY_BRANDS) {
      for (const urlText of [brand.storeUrl, brand.introUrl]) {
        expect(urlText.startsWith('https://')).toBe(true);
        const url = new URL(urlText);
        expect(allowedHosts).toContain(url.host);
      }
    }
  });

  it('getApplyBrand 合法 key 命中对应品牌；null/undefined/空串/未知值一律回退牛客且不抛错', () => {
    expect(getApplyBrand('nowcoder').key).toBe('nowcoder');
    expect(getApplyBrand('nextoffer').key).toBe('nextoffer');

    const fallback = APPLY_BRANDS[0];
    expect(fallback.key).toBe('nowcoder');
    for (const invalid of [null, undefined, '', 'unknown']) {
      expect(() => getApplyBrand(invalid)).not.toThrow();
      expect(getApplyBrand(invalid)).toBe(fallback);
    }
  });
});

describe('buildProfileCompleteness 档案完善度', () => {
  it('六项关键事实齐全时判定已完善且缺失列表为空', () => {
    const result = buildProfileCompleteness(candidate());
    expect(result).toEqual({ complete: true, missingLabels: [] });
  });

  it('null/undefined 入参按未完善处理，缺失项按固定顺序列出六项且不抛错', () => {
    for (const input of [null, undefined]) {
      const result = buildProfileCompleteness(input);
      expect(result.complete).toBe(false);
      expect(result.missingLabels).toEqual(['姓名', '学历', '毕业届别', '目标方向', '技能清单', '经历']);
    }
  });

  it('空白字符串与空白数组一律视为缺失（trim 后判定）', () => {
    const result = buildProfileCompleteness(
      candidate({ name: '   ', education: ' ', cohort: '', targetDirections: ['  '], skills: [] }),
    );

    expect(result.complete).toBe(false);
    expect(result.missingLabels).toEqual(['姓名', '学历', '毕业届别', '目标方向', '技能清单']);
  });

  it('只缺部分字段时精确返回缺失项，顺序与固定六项一致', () => {
    const result = buildProfileCompleteness(candidate({ skills: [], cohort: '' }));
    expect(result.complete).toBe(false);
    expect(result.missingLabels).toEqual(['毕业届别', '技能清单']);
  });

  it('经历只有空壳（无名称也无描述/空数组）时判定缺经历', () => {
    const emptyShell = buildProfileCompleteness(
      candidate({
        experiences: [
          { kind: '实习', name: '  ', role: '', period: '', description: '', metrics: [] },
        ],
      }),
    );
    expect(emptyShell.missingLabels).toEqual(['经历']);

    const noExperience = buildProfileCompleteness(candidate({ experiences: [] }));
    expect(noExperience.missingLabels).toEqual(['经历']);
  });

  it('结构残缺（数组字段为 null/非数组、经历项为 null）不抛错且按缺失分类', () => {
    const broken = {
      name: '王芳',
      education: '本科',
      cohort: '2026 届',
      targetDirections: null,
      skills: 'not-an-array',
      experiences: [null],
    };

    const result = buildProfileCompleteness(broken);
    expect(result.complete).toBe(false);
    expect(result.missingLabels).toEqual(['目标方向', '技能清单', '经历']);
  });

  it('不可变性：调用后入参及其嵌套数组引用与内容不变', () => {
    const profile = candidate();
    const snapshot = JSON.stringify(profile);
    const directionsRef = profile.targetDirections;
    const experiencesRef = profile.experiences;

    buildProfileCompleteness(profile);

    expect(JSON.stringify(profile)).toBe(snapshot);
    expect(profile.targetDirections).toBe(directionsRef);
    expect(profile.experiences).toBe(experiencesRef);
  });
});
