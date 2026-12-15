// S60 简历新手闭环内容模块：4 类模板卡 + 3 个真实制作工具 + 方向筛选纯函数。
// 纪律：
// 1. 本模块只持有静态文案与 URL 文本，不 import fetch/window/document/React，node 环境可直接单测；
// 2. 外链打开只发生在组件层（target=_blank + rel=noopener noreferrer），此处不持有任何 DOM 行为；
// 3. 工具只作为第三方入口，不承诺站内代做，也不上传用户简历。
export type ResumeTemplateDirection = 'data' | 'product' | 'engineering' | 'general';

export interface ResumeTemplate {
  /** 稳定键，组件 key 与测试锚点 */
  id: string;
  /** 方向归属：四个方向各一份模板 */
  direction: ResumeTemplateDirection;
  /** 方向中文名，直接展示在模板卡上 */
  directionLabel: string;
  /** 模板名 */
  name: string;
  /** 适用人群一句话 */
  audience: string;
  /** 模板包含的板块，顺序即建议排版顺序 */
  modules: readonly string[];
  /** 命中该方向的关键词，供按档案目标方向筛选 */
  keywords: readonly string[];
}

export interface ResumeTool {
  /** 稳定键 */
  id: string;
  /** 平台名 */
  name: string;
  /** 官网入口（组件层新标签打开） */
  url: string;
  /** 一句话特点 */
  note: string;
}

/** 四类方向模板：每个方向恰一份，覆盖教育 / 实习 / 项目 / 技能四个必备板块 */
export const RESUME_TEMPLATES: readonly ResumeTemplate[] = [
  {
    id: 'tpl-data',
    direction: 'data',
    directionLabel: '数据分析',
    name: '数据成果前置版',
    audience: '有 1–2 段数据分析实习，想先用指标与工具链证明能力的同学',
    modules: ['教育背景', '实习经历', '项目经历', '技能清单'],
    keywords: ['数据', '分析', '算法', '商业分析', 'BI'],
  },
  {
    id: 'tpl-product',
    direction: 'product',
    directionLabel: '产品运营',
    name: '产品迭代叙事版',
    audience: '做过产品、运营或增长项目，需要把需求、动作和结果讲成一条线的同学',
    modules: ['教育背景', '实习经历', '项目经历', '技能清单'],
    keywords: ['产品', '运营', '增长', '市场', '用户研究'],
  },
  {
    id: 'tpl-engineering',
    direction: 'engineering',
    directionLabel: '技术研发',
    name: '技术项目优先版',
    audience: '有可展示的代码或工程项目，想用技术栈与上线产出打动面试官的同学',
    modules: ['教育背景', '项目经历', '实习经历', '技能清单'],
    keywords: ['技术', '研发', '开发', '前端', '后端', '测试'],
  },
  {
    id: 'tpl-general',
    direction: 'general',
    directionLabel: '通用校招',
    name: '通用校招单页版',
    audience: '经历以校园与竞赛为主，需要一页讲清基本信息、课程与潜力的同学',
    modules: ['教育背景', '实习经历', '项目经历', '技能清单'],
    keywords: ['通用', '校招', '校园', '实习'],
  },
];

/** 三个真实可用的第三方在线简历工具：只用官方首页，链接均 https */
export const RESUME_TOOLS: readonly ResumeTool[] = [
  {
    id: 'tool-qmjianli',
    name: '全民简历',
    url: 'https://www.qmjianli.com/',
    note: '填空式在线简历，按模块引导填写，可导出 PDF',
  },
  {
    id: 'tool-wondercv',
    name: '超级简历',
    url: 'https://www.wondercv.com/',
    note: '校招模板与逐条润色提示，适合第一次写简历',
  },
  {
    id: 'tool-canva',
    name: 'Canva 简历',
    url: 'https://www.canva.cn/resumes/',
    note: '拖拽排版、模板多，导出时选 PDF 标准格式',
  },
];

/** 无方向约束时的哨兵值：与界面「全部」筛选共用同一口径 */
const ALL_DIRECTIONS = '全部';

/**
 * 按目标方向筛选模板。
 * - 空串 / null / undefined / 「全部」→ 返回全部模板（新数组，调用方改动不影响常量）；
 * - 方向键、方向中文名、或关键词包含匹配（如「AI 数据分析」「技术研发」）→ 返回命中的模板；
 * - 未命中任何方向 → 回退全部模板，绝不返回空列表让界面开天窗。
 */
export function filterResumeTemplates(direction?: string | null): ResumeTemplate[] {
  const keyword = typeof direction === 'string' ? direction.trim() : '';
  if (keyword === '' || keyword === ALL_DIRECTIONS) {
    return [...RESUME_TEMPLATES];
  }

  const matched = RESUME_TEMPLATES.filter(
    (template) =>
      template.direction === keyword.toLowerCase() ||
      template.directionLabel === keyword ||
      template.keywords.some((item) => keyword.includes(item)),
  );
  return matched.length > 0 ? [...matched] : [...RESUME_TEMPLATES];
}
