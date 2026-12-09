// S21 网申助手纯函数模块：档案字段复制映射、全文拼装、插件教学步骤与商店链接常量。
// 纪律（范式对齐 S20 resumeGapModel.ts）：
// 1. 不 import React/DOM/fetch/storage，node 环境可直接单测；触网只在 ApplyKit.tsx 薄编排层。
// 2. 教学步骤与商店链接为模块内固定常量，同输入同输出；商店 URL 与任务书第一节 PM 实测链接逐字一致。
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

export interface PluginStoreLink {
  key: string;
  label: string;
  url: string;
  hint: string;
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

/**
 * 第三方浏览器扩展商店搜索页（PM 已于 2026-12-10 实测可达）。
 * 严格两条：均为持久稳定的商店搜索页而非单个扩展详情页；禁止改写或杜撰其他链接。
 */
export const PLUGIN_STORE_LINKS: readonly PluginStoreLink[] = [
  {
    key: 'chrome-web-store',
    label: 'Chrome 网上应用店',
    url: 'https://chromewebstore.google.com/search/autofill?hl=zh-CN',
    hint: '搜索 autofill 自动填充类扩展，按评价、权限与用户量自行评估后安装',
  },
  {
    key: 'edge-addons',
    label: 'Microsoft Edge 加载项',
    url: 'https://microsoftedge.microsoft.com/addons/search/autofill?hl=zh-cn',
    hint: '搜索 autofill 自动填充类扩展，适配 Edge 浏览器，安装前请核对权限',
  },
];

/** 固定教学五步：模块内集中声明，同输入同输出，组件只负责有序渲染 */
export const APPLY_GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: '安装自动填充扩展',
    desc: '从下方第三方商店入口搜索 autofill 类自动填充扩展，核对权限、评价与隐私政策后自行安装。',
  },
  {
    title: '在网申表单页配置并识别字段',
    desc: '打开目标岗位的网申表单，按扩展引导识别姓名、学历、经历等待填字段与输入框的对应关系。',
  },
  {
    title: '回到本页一键复制档案字段',
    desc: '在下方复制区逐字段复制，或使用「复制全部档案」一次性获取已保存档案的完整文本。',
  },
  {
    title: '粘贴或交由扩展填充',
    desc: '将复制内容粘贴到对应输入框，或交由已安装的扩展按字段映射自动填充表单。',
  },
  {
    title: '提交前逐项核对',
    desc: '逐项核对填充结果，重点确认经历顺序、起止时间与量化指标无误后再提交申请。',
  },
];
