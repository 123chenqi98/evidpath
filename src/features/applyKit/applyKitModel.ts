// S60 网申助手内容模块：四节点网申链路（双品牌文案切换）与档案完善度判定。
// 纪律（范式对齐 S20 resumeGapModel.ts）：
// 1. 不 import React/DOM/fetch/storage，node 环境可直接单测；内联 SVG 渲染与外链点击只在 ApplyKit.tsx 薄编排层。
// 2. 链路节点、品牌文案与四条官方 URL 为模块内固定常量，同输入同输出；四条 URL 与既有官方入口逐字一致。
// 3. 所有判定只读入参、不可变；null/undefined/结构残缺按安全空值兜底，绝不抛错、输出不含 undefined/null 字样。
import type { Candidate } from '@/types';

/** 链路节点稳定键：安装 → 打开官网 → 唤起识别 → 核对提交，顺序固定不可重排 */
export type ApplyChainStepKey = 'install' | 'open' | 'trigger' | 'review';

/** 节点内联 SVG 示意图键：扩展图标 / 浏览器窗口 / 表单字段高亮 / 提交按钮 */
export type ApplyChainIllustration = 'extension' | 'browser' | 'fields' | 'submit';

export interface ApplyChainNode {
  /** 稳定键，组件 key 与测试锚点 */
  key: ApplyChainStepKey;
  /** 节点标题：两品牌共用四步骨架 */
  title: string;
  /** 一句动作说明（品牌化，说明用户要做什么） */
  desc: string;
  /** 「这一步你会看到」的具体预期（品牌化，说明页面会发生什么） */
  expect: string;
  /** 内联 SVG 示意图键，不依赖任何外链图片 */
  illustration: ApplyChainIllustration;
}

export type ApplyBrandKey = 'nowcoder' | 'nextoffer';

export interface ApplyBrand {
  /** 品牌稳定键，切换 state 只存该键 */
  key: ApplyBrandKey;
  /** 页面标题用完整品牌名 */
  name: string;
  /** 品牌卡短标签 */
  shortName: string;
  /** 品牌卡一句话说明 */
  cardHint: string;
  /** Chrome 商店扩展详情页逐字链接 */
  storeUrl: string;
  /** 官方介绍/教学页逐字链接 */
  introUrl: string;
  /** 商店卡一句话说明 */
  storeHint: string;
  /** 介绍卡一句话说明 */
  introHint: string;
  /** 分品牌四节点链路：骨架固定，文案随品牌切换 */
  chain: readonly ApplyChainNode[];
}

/** 字符串安全化：非字符串或空白一律收敛为 trim 后的字符串，缺省 '' */
function safeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 数组安全化：非法数组返回 []；元素逐项 trim 并剔除空串，不修改入参 */
function safeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => safeText(item)).filter((item) => item !== '');
}

/* ---- 四步链路骨架标题：两品牌共用，测试锁定顺序 ---- */
const CHAIN_TITLES: Record<ApplyChainStepKey, { title: string; illustration: ApplyChainIllustration }> = {
  install: { title: '安装扩展', illustration: 'extension' },
  open: { title: '打开招聘官网', illustration: 'browser' },
  trigger: { title: '唤起扩展识别字段', illustration: 'fields' },
  review: { title: '核对并提交', illustration: 'submit' },
};

/** 按固定骨架拼装品牌链路：desc/expect 由品牌提供，标题与示意图键来自共享骨架 */
function buildChain(copy: Record<ApplyChainStepKey, { desc: string; expect: string }>): ApplyChainNode[] {
  return (Object.keys(CHAIN_TITLES) as ApplyChainStepKey[]).map((key) => ({
    key,
    title: CHAIN_TITLES[key].title,
    illustration: CHAIN_TITLES[key].illustration,
    desc: copy[key].desc,
    expect: copy[key].expect,
  }));
}

/** 双品牌常量：顺序固定 nowcoder 在前，模块内集中声明、同输入同输出 */
export const APPLY_BRANDS: readonly ApplyBrand[] = [
  {
    key: 'nowcoder',
    name: '牛客网申助手',
    shortName: '牛客',
    cardHint: '先完善牛客在线简历，再在表单页自动填充',
    storeUrl: 'https://chromewebstore.google.com/detail/jmejcdhpfajaoooiimlhlfojljblkeni',
    introUrl: 'https://www.nowcoder.com/my/resume-plugin-intro',
    storeHint: 'Chrome 网上应用店官方扩展页，安装前可核对权限、评价与隐私政策',
    introHint: '牛客官方介绍页：按引导完善牛客在线简历，了解扩展唤起与字段识别方式',
    chain: buildChain({
      install: {
        desc: '在 Chrome 网上应用店点「添加至 Chrome」，把牛客网申助手装进浏览器并固定到工具栏。',
        expect: '浏览器右上角出现牛客图标，扩展菜单里能看到「牛客网申助手」。',
      },
      open: {
        desc: '打开牛客网申助手介绍页，按页面引导完善牛客在线简历——扩展自动填充的资料就来自这里。',
        expect: '介绍页出现「安装扩展 / 完善简历」两步引导，并显示在线简历的完整度。',
      },
      trigger: {
        desc: '在北森、飞书招聘、Moka 等招聘平台的网申表单页点击扩展图标，让它识别当前页面的字段。',
        expect: '表单里的姓名、学校、经历等输入框被自动填上，扩展浮层列出识别到的字段。',
      },
      review: {
        desc: '逐项核对扩展填进去的内容，时间、顺序与量化指标以本站档案为准；缺口回简历页补齐后再提交。',
        expect: '所有必填项都有值且与档案一致，提交按钮可以点击。',
      },
    }),
  },
  {
    key: 'nextoffer',
    name: 'NextOffer 网申助手',
    shortName: 'NextOffer',
    cardHint: '按官方引导完善站内档案，表单页一键填表',
    storeUrl:
      'https://chromewebstore.google.com/detail/nextoffer-%E7%BD%91%E7%94%B3%E4%B8%80%E9%94%AE%E5%A1%AB%E8%A1%A8/lnmfampebafdeamnbheiklcnbnapnjhb',
    introUrl: 'https://www.nextoffer.net/apply',
    storeHint: 'Chrome 网上应用店官方扩展页，安装前可核对权限、评价与隐私政策',
    introHint: 'NextOffer 官方教学页：含约 30 秒填表引导，两步完成档案完善与插件安装',
    chain: buildChain({
      install: {
        desc: '在 Chrome 网上应用店点「添加至 Chrome」安装 NextOffer 网申一键填表，并固定到工具栏。',
        expect: '浏览器右上角出现 NextOffer 图标，扩展详情页显示已启用。',
      },
      open: {
        desc: '打开 nextoffer.net/apply，按页面给出的约 30 秒填表引导完善站内档案。',
        expect: '引导页逐步提示要填的档案字段，站内档案显示已完善。',
      },
      trigger: {
        desc: '打开目标岗位的网申表单页，点扩展图标对姓名、学历、经历等字段一键填充。',
        expect: '表单字段被批量填好，扩展提示本次识别并填充的字段数量。',
      },
      review: {
        desc: '回到表单核对 NextOffer 填进去的内容，与本站档案比对时间、顺序与量化指标；缺口回简历页补齐后再提交。',
        expect: '扩展提示填充完成并列出未识别项，补完即可提交。',
      },
    }),
  },
];

/**
 * 按 key 取品牌常量：命中两品牌之一返回对应项；null/undefined/非法值一律安全回退 APPLY_BRANDS[0]（牛客），
 * 绝不抛错、不返回 undefined。
 */
export function getApplyBrand(key: unknown): ApplyBrand {
  const matched = APPLY_BRANDS.find((brand) => brand.key === key);
  return matched ?? APPLY_BRANDS[0];
}

/* ---- 档案完善度：只回答「完整 / 缺什么」，不承载任何复制能力 ---- */
export interface ProfileCompleteness {
  /** 六项关键事实齐全时为 true */
  complete: boolean;
  /** 缺失项中文标签，按固定顺序排列；complete=true 时为空数组 */
  missingLabels: string[];
}

/**
 * Candidate → 完善度判定。
 * 固定六项：姓名 / 学历 / 毕业届别 / 目标方向 / 技能清单 / 经历。
 * null/undefined/结构残缺不抛错，按缺失处理；不修改入参。
 */
export function buildProfileCompleteness(profile: Candidate | null | undefined): ProfileCompleteness {
  const source = (profile ?? {}) as Partial<Candidate>;
  const experiences = Array.isArray(source.experiences) ? source.experiences : [];
  const hasExperience = experiences.some((experience) => {
    if (!experience || typeof experience !== 'object') return false;
    return safeText(experience.name) !== '' || safeText(experience.description) !== '';
  });

  const checks: Array<{ label: string; ready: boolean }> = [
    { label: '姓名', ready: safeText(source.name) !== '' },
    { label: '学历', ready: safeText(source.education) !== '' },
    { label: '毕业届别', ready: safeText(source.cohort) !== '' },
    { label: '目标方向', ready: safeStringList(source.targetDirections).length > 0 },
    { label: '技能清单', ready: safeStringList(source.skills).length > 0 },
    { label: '经历', ready: hasExperience },
  ];

  const missingLabels = checks.filter((check) => !check.ready).map((check) => check.label);
  return { complete: missingLabels.length === 0, missingLabels };
}
