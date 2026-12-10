// S21 网申助手纯函数模块（S27 双品牌化）：档案字段复制映射、全文拼装、牛客/NextOffer 双品牌教学步骤与官方链接常量。
// 纪律（范式对齐 S20 resumeGapModel.ts）：
// 1. 不 import React/DOM/fetch/storage，node 环境可直接单测；触网只在 ApplyKit.tsx 薄编排层。
// 2. 双品牌教学步骤与官方链接为模块内固定常量，同输入同输出；四条 URL 与任务书第一节 PM 实测链接逐字一致。
// 3. 所有映射只读入参、不可变；null/undefined/结构残缺按安全空值兜底，绝不抛错、输出不含 undefined/null 字样。
import type { Candidate, ExperienceItem } from '@/types';

export interface CopyField {
  /** 稳定键：name/education/cohort/targetDirections/preferredCities/skills/experience-0... */
  key: string;
  /** 中文标签 */
  label: string;
  /** 已拼为单行/多行字符串；无数据时为 ''（组件据此禁用按钮） */
  value: string;
}

export interface GuideStep {
  title: string;
  desc: string;
}

/** 字符串安全化：非字符串或空白一律收敛为 trim 后的字符串，缺省 '' */
function safeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 数组安全化：非法数组返回 []；元素逐项 trim 并剔除空串，不修改入参数组 */
function safeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => safeText(item)).filter((item) => item !== '');
}

/** 数组字段按「、」拼接，空数组给 '' */
function joinList(value: unknown): string {
  return safeStringList(value).join('、');
}

/** 单段经历 → 一个复制字段；缺项跳行，全空时 value 为 ''，不修改入参 */
function buildExperienceField(experience: ExperienceItem | undefined, index: number): CopyField {
  const exp = (experience ?? {}) as Partial<ExperienceItem>;
  const kind = safeText(exp.kind);
  const name = safeText(exp.name);
  const role = safeText(exp.role);
  const period = safeText(exp.period);
  const description = safeText(exp.description);

  const lines: string[] = [];
  const rolePeriod = [role, period].filter(Boolean).join(' · ');
  if (rolePeriod !== '') lines.push(rolePeriod);
  if (description !== '') lines.push(description);
  for (const metric of safeStringList(exp.metrics)) {
    lines.push(`量化指标：${metric}`);
  }

  return {
    key: `experience-${index}`,
    label: `经历${index + 1}｜${kind}·${name}`,
    value: lines.join('\n'),
  };
}

/**
 * Candidate → 有序复制字段。
 * 固定顺序：姓名 → 学历 → 毕业届别 → 目标方向 → 偏好城市 → 技能清单 → 各段经历（按数组序）。
 * 入参为 null/undefined/结构残缺时不抛错，按安全空值兜底；不修改入参及其嵌套数组。
 */
export function buildCopyFields(profile: Candidate): CopyField[] {
  const source = (profile ?? {}) as Partial<Candidate>;
  const fields: CopyField[] = [
    { key: 'name', label: '姓名', value: safeText(source.name) },
    { key: 'education', label: '学历', value: safeText(source.education) },
    { key: 'cohort', label: '毕业届别', value: safeText(source.cohort) },
    { key: 'targetDirections', label: '目标方向', value: joinList(source.targetDirections) },
    { key: 'preferredCities', label: '偏好城市', value: joinList(source.preferredCities) },
    { key: 'skills', label: '技能清单', value: joinList(source.skills) },
  ];

  const experiences = Array.isArray(source.experiences) ? source.experiences : [];
  experiences.forEach((experience, index) => {
    fields.push(buildExperienceField(experience, index));
  });

  return fields;
}

/**
 * 由复制字段拼全文：每行「标签：值」，跳过 value==='' 的字段，行间 \n；入参为空数组返回 ''。
 */
export function buildFullProfileText(fields: CopyField[]): string {
  if (!Array.isArray(fields) || fields.length === 0) return '';
  return fields
    .filter((field) => field !== null && typeof field === 'object' && field.value !== '')
    .map((field) => `${field.label}：${field.value}`)
    .join('\n');
}

/* ---- S27 双品牌网申助手：牛客 / NextOffer（四条 URL 与任务书第一节 PM 实测链接逐字一致，禁止改写或杜撰） ---- */
export type ApplyBrandKey = 'nowcoder' | 'nextoffer';

export interface ApplyBrand {
  /** 品牌稳定键，切换 state 只存该键 */
  key: ApplyBrandKey;
  /** 页面标题用完整品牌名 */
  name: string;
  /** 切换按钮短标签 */
  tabLabel: string;
  /** Chrome 商店扩展详情页逐字链接 */
  storeUrl: string;
  /** 官方介绍/教学页逐字链接 */
  introUrl: string;
  /** 商店卡一句话说明 */
  storeHint: string;
  /** 介绍卡一句话说明 */
  introHint: string;
  /** 分品牌五步教学 */
  guideSteps: readonly GuideStep[];
}

/** 双品牌常量：顺序固定 nowcoder 在前，模块内集中声明、同输入同输出 */
export const APPLY_BRANDS: readonly ApplyBrand[] = [
  {
    key: 'nowcoder',
    name: '牛客网申助手',
    tabLabel: '牛客',
    storeUrl: 'https://chromewebstore.google.com/detail/jmejcdhpfajaoooiimlhlfojljblkeni',
    introUrl: 'https://www.nowcoder.com/my/resume-plugin-intro',
    storeHint: 'Chrome 网上应用店官方扩展页，安装前可核对权限、评价与隐私政策',
    introHint: '牛客官方介绍页：按引导完善牛客在线简历，了解扩展唤起与字段识别方式',
    guideSteps: [
      {
        title: '安装牛客网申助手扩展',
        desc: '前往 Chrome 网上应用店安装「牛客网申助手」扩展，安装前核对权限、评价与隐私政策。',
      },
      {
        title: '完善牛客在线简历',
        desc: '打开牛客网申助手介绍页，按页面引导完善牛客在线简历，作为扩展自动填充的资料来源。',
      },
      {
        title: '在网申表单页唤起扩展识别字段',
        desc: '在北森、飞书、Moka 等招聘平台的网申表单页唤起扩展，由其识别待填字段并自动填充。',
      },
      {
        title: '回到本页一键复制补全未覆盖项',
        desc: '回到本页一键复制档案字段，手动补全扩展未覆盖的输入项。',
      },
      {
        title: '提交前逐项核对',
        desc: '提交前逐项核对经历顺序、起止时间与量化指标，确认无误后再提交申请。',
      },
    ],
  },
  {
    key: 'nextoffer',
    name: 'NextOffer 网申助手',
    tabLabel: 'NextOffer',
    storeUrl:
      'https://chromewebstore.google.com/detail/nextoffer-%E7%BD%91%E7%94%B3%E4%B8%80%E9%94%AE%E5%A1%AB%E8%A1%A8/lnmfampebafdeamnbheiklcnbnapnjhb',
    introUrl: 'https://www.nextoffer.net/apply',
    storeHint: 'Chrome 网上应用店官方扩展页，安装前可核对权限、评价与隐私政策',
    introHint: 'NextOffer 官方教学页：含约 30 秒模拟填表引导，两步完成档案完善与插件安装',
    guideSteps: [
      {
        title: '安装 NextOffer 网申一键填表扩展',
        desc: '前往 Chrome 网上应用店安装「NextOffer 网申一键填表」扩展，安装前核对权限、评价与隐私政策。',
      },
      {
        title: '观看模拟填表引导并完善站内档案',
        desc: '打开 nextoffer.net/apply 观看约 30 秒模拟填表引导，按两步教学完善站内档案。',
      },
      {
        title: '在目标岗位表单页唤起自动填充',
        desc: '打开目标岗位的网申表单页，唤起扩展对姓名、学历、经历等字段自动填充。',
      },
      {
        title: '回到本页一键复制档案作为兜底',
        desc: '回到本页一键复制档案字段，作为扩展未识别字段的手动兜底。',
      },
      {
        title: '提交前逐项核对后提交',
        desc: '逐项核对填充结果，确认经历顺序、起止时间与量化指标无误后再提交申请。',
      },
    ],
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
