// 循岗 EvidPath · S2 确定性解析词典
// 所有词典均为静态常量，解析过程不读取任何外部状态，保证同输入必同输出。

// 学历门槛（按文本首次出现命中，文本中每篇 JD 只出现一个层级）
export const EDUCATION_LEVELS = ['博士', '硕士', '本科', '大专'];

// S25 学历同义词归一表：把简历常见写法映射回四值枚举（博士/硕士/本科/大专）。
// key 严格按长度降序声明，保证「博士研究生/硕士研究生」优先于「研究生」命中，
// 避免短词抢先把研究生误判为硕士。ES 对象字符串键按声明序保序，遍历即长 key 优先。
export const EDUCATION_SYNONYMS = {
  博士研究生: '博士',
  硕士研究生: '硕士',
  大学本科: '本科',
  研究生: '硕士',
  学士: '本科',
  专科: '大专',
};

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

// ============================================================================
// S14 真实版式简历解析新增词典（只增不改：以下常量不影响 S2 既有解析口径）
// 全部为静态常量，解析过程无 IO、无随机、无时间依赖，同输入必同输出。
// ============================================================================

// 联系方式正则：手机号 11 位（1[3-9] 开头）、常规邮箱
export const PHONE_PATTERN = /1[3-9]\d{9}/;
export const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

// 姓名标签（人造标签版式兜底，样例 PDF 使用）
export const NAME_LABELS = ['姓名'];

// 求职意向 / 目标方向标签
export const TARGET_DIRECTION_LABELS = ['目标方向', '求职意向', '意向岗位', '求职目标'];

// 偏好城市标签
export const CITY_PREFERENCE_LABELS = ['偏好城市', '意向城市', '工作地点', '期望城市'];

// 学历标签、届别标签（标签分支用）
export const EDUCATION_LABELS = ['学历', '最高学历'];
export const COHORT_LABELS = ['届别'];

// 技能章节 / 标签（长标题在前，匹配时按最长标题命中，避免「技能」抢先命中「技能清单」）
export const SKILL_SECTION_TITLES = ['专业技能', '技能特长', '技能清单', '技能'];

// 真实简历章节词典：key 为归一化章节类型，titles 为可能出现的章节标题。
// 同一 key 内长标题在前；章节切分按「最长标题优先」匹配，允许中英文冒号与空格差异。
export const RESUME_SECTION_RULES = [
  // S25 追加「求职意向」「个人简介」标题：只增标题、不改 key，供目标方向章节兜底通道识别
  { key: 'profile', titles: ['个人信息', '基本信息', '个人概况', '基本情况', '求职意向', '个人简介', '联系方式', 'Contact', 'Personal Information', 'Profile', 'Summary'] },
  { key: 'education', titles: ['教育背景', '教育经历', '教育情况', '学历背景', '教育', 'Education', 'Academic Background'] },
  { key: 'internship', titles: ['实习经历', '实习经验', '工作经历', '工作经验', '实践经历', 'Internships', 'Internship Experience', 'Work Experience', 'Professional Experience', 'Experience'] },
  { key: 'project', titles: ['项目经历', '项目经验', '项目介绍', '项目实战', 'Projects', 'Project Experience'] },
  { key: 'personal', titles: ['个人经历', '社会经历', '志愿经历', '志愿服务', '个人活动', 'Activities', 'Volunteer Experience', 'Personal Experience'] },
  { key: 'skill', titles: ['专业技能', '技能特长', '技能清单', '技能', 'Skills', 'Technical Skills'] },
  { key: 'campus', titles: ['校园经历', '社团经历', '在校经历', '校园活动', 'Leadership', 'Campus Experience', 'Extracurricular Activities'] },
  { key: 'honor', titles: ['荣誉奖项', '荣誉证书', '获奖情况', '获得荣誉', '证书', '获得奖项', 'Awards', 'Honors', 'Certifications'] },
  { key: 'evaluation', titles: ['自我评价', '个人评价', '自我总结', 'Self Assessment'] },
  { key: 'research', titles: ['科研经历', '研究经历', '论文发表', '学术成果', 'Research Experience', 'Publications'] },
  { key: 'portfolio', titles: ['作品集', '作品展示', 'Portfolio'] },
];

// 章节类型 → 经历 kind 的映射（ParsedExperience.kind 沿用既有字符串口径）
export const SECTION_KIND_MAP = {
  internship: '实习',
  work: '工作',
  project: '项目',
  campus: '校园',
};

// 经历条目日期区间模式：20xx.xx-20xx.xx / 20xx年x月 / 至今，区间部分可选（兼容单起始日期）
export const PERIOD_PATTERN =
  /20\d{2}\s*[.\-年/]\s*\d{1,2}\s*月?\s*(?:[-–—~至到]\s*(?:20\d{2}\s*[.\-年/]\s*\d{1,2}\s*月?|至今|今))?/;

// 毕业时间推导届别模式：毕业时间 2027.06 / 2027-06 / 2027 年 6 月
export const GRADUATION_DATE_PATTERN =
  /毕业(?:时间|年份)?\s*[：:]?\s*(20\d{2})\s*[.\-年/]\s*\d{1,2}\s*月?/;
