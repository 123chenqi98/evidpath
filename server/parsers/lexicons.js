// 循岗 EvidPath · S2 确定性解析词典
// 所有词典均为静态常量，解析过程不读取任何外部状态，保证同输入必同输出。

// 学历门槛（按文本首次出现命中，文本中每篇 JD 只出现一个层级）
export const EDUCATION_LEVELS = ['博士', '硕士', '本科', '大专'];

// 毕业届别，如「2027 届」
export const COHORT_PATTERN = /(20\d{2})\s*届/;

// 城市词典：JD 原文普遍不写城市（城市只出现在虚构公司名前缀），
// 因此城市规则的扫描语料为「公司名 + JD 原文」，其余规则只扫描 JD 原文。
export const CITY_DICTIONARY = [
  '北京', '上海', '广州', '深圳', '成都', '杭州', '南京', '武汉',
  '西安', '苏州', '重庆', '天津', '长沙', '青岛', '厦门', '合肥', '郑州',
];

// 技能词典：canonical 为输出标准名，patterns 为原文命中别名（长别名在前）。
// 解析只做词典命中，不推断、不补全，未在原文出现的技能不会出现在结果里。
export const SKILL_LEXICON = [
  { canonical: 'SQL', patterns: ['SQL'] },
  { canonical: 'Excel', patterns: ['Excel'] },
  { canonical: 'Python', patterns: ['Python'] },
  { canonical: 'pandas', patterns: ['pandas'] },
  { canonical: 'FineBI', patterns: ['FineBI'] },
  { canonical: 'Tableau', patterns: ['Tableau'] },
  { canonical: 'A/B 测试', patterns: ['A/B 测试', 'A/B'] },
  { canonical: '数据可视化', patterns: ['数据可视化', '可视化'] },
  { canonical: '指标口径治理', patterns: ['指标口径', '口径'] },
  { canonical: '机器学习', patterns: ['机器学习'] },
  { canonical: '统计学', patterns: ['统计学', '统计'] },
  { canonical: 'LLM Prompt 工程', patterns: ['Prompt 工程', 'Prompt'] },
  { canonical: 'RAG 基础应用', patterns: ['RAG'] },
  { canonical: '大模型应用', patterns: ['大模型', 'LLM'] },
  { canonical: 'Java', patterns: ['Java'] },
  { canonical: 'Scala', patterns: ['Scala'] },
  { canonical: '数据仓库', patterns: ['数据仓库', '数仓'] },
  { canonical: 'Spark', patterns: ['Spark'] },
  { canonical: 'Hadoop', patterns: ['Hadoop'] },
  { canonical: 'ETL', patterns: ['ETL'] },
  { canonical: '数据治理', patterns: ['数据质量治理', '数据治理'] },
  { canonical: '实时计算', patterns: ['实时特征', '实时'] },
  { canonical: '用户行为分析', patterns: ['玩家行为', '用户行为'] },
  { canonical: '基础统计', patterns: ['基础统计'] },
  { canonical: '客户沟通', patterns: ['客户沟通', '客户响应'] },
];

// 职责句动词线索
export const DUTY_KEYWORDS = [
  '负责', '承担', '承接', '搭建', '参与', '维护', '产出', '响应',
  '完成', '推广', '定位', '设计', '开发', '提供', '开展', '针对', '培训',
];

// 要求句线索（判定优先级高于职责句）
export const REQUIREMENT_KEYWORDS = [
  '要求', '希望', '熟练', '掌握', '熟悉', '了解', '理解', '具备',
  '优先', '需要', '任职要求', '接受',
];

// 加分语境：落在这些句子里的技能归入加分技能集
export const PREFERRED_CONTEXT_KEYWORDS = ['优先', '加分', '更佳'];

// 简历动作词词典：从经历描述中抽取的动作动词（按词典顺序去重保序）
export const ACTION_VERBS = [
  '主导', '负责', '搭建', '重构', '构建', '设计', '整合', '输出',
  '组织', '培训', '参与', '开发', '维护', '支撑', '提出', '回收',
  '清洗', '产出', '完成',
];

// 风险线索词典：keyword 为命中词，label 为对外展示的风险名
// 顺序即输出顺序，保持确定性。
export const RISK_LEXICON = [
  { keyword: '加班', label: '明示加班' },
  { keyword: '值班', label: '晚间值班' },
  { keyword: '大小周', label: '大小周' },
  { keyword: '驻场', label: '客户驻场' },
  { keyword: '出差', label: '出差要求' },
  { keyword: '外包', label: '外包用工' },
  { keyword: '派遣', label: '劳务派遣' },
  { keyword: '计件', label: '计件薪酬' },
  { keyword: '面议', label: '薪资面议' },
  { keyword: '预研', label: '入职前预研任务' },
  { keyword: '考核', label: '考核定岗' },
];
