// S2 解析产物类型（新增文件，不改 S1 四张表既有字段）
// 与 server/parsers/*.js 的输出结构保持一一对应。

/** 风险线索：词典命中 + 原文片段证据 */
export interface ParsedRiskClue {
  /** 命中的词典关键词 */
  keyword: string;
  /** 对外展示的风险名 */
  label: string;
  /** 命中词所在整句原文，供证据链回溯 */
  evidence: string;
}

/** JD 硬门槛 */
export interface ParsedHardGates {
  /** 学历门槛，原文未提及为 null */
  education: string | null;
  /** 毕业届别，如「2027 届」 */
  cohort: string | null;
  /** 工作城市（城市词典扫描公司名 + JD 原文） */
  city: string | null;
}

/** JD 确定性解析产物 */
export interface ParsedJobProfile {
  jobId: string;
  /** 解析器版本，规则变更时递增 */
  parserVersion: string;
  hardGates: ParsedHardGates;
  /** 职责要点（原文整句） */
  responsibilityPoints: string[];
  /** 要求要点（原文整句） */
  requirementPoints: string[];
  /** 必备技能词集（原文词典命中） */
  requiredSkills: string[];
  /** 加分技能词集（命中「优先/加分/更佳」语境） */
  preferredSkills: string[];
  /** 风险线索，按词典顺序输出 */
  riskClues: ParsedRiskClue[];
}

/** 简历基本信息（解析产物） */
export interface ParsedResumeBasic {
  name: string | null;
  education: string | null;
  cohort: string | null;
  targetDirections: string[];
  preferredCities: string[];
}

/** 单段经历的结构化解析结果 */
export interface ParsedExperience {
  kind: string;
  name: string;
  role: string;
  period: string;
  /** 动作词（词典命中） */
  actionWords: string[];
  /** 量化指标（量化指标区块内的条目） */
  metrics: string[];
  /** 工具栈（技能词典命中） */
  toolStack: string[];
}

/** 字段证据：置信度 + 命中该取值的原文片段（未识别时 evidence 为 null，禁止伪造） */
export interface FieldEvidence {
  confidence: 'high' | 'medium' | 'low';
  /** 命中该取值的原文片段；未识别时为 null */
  evidence: string | null;
}

/** 联系方式（S14 真实版式解析新增，识别不到为 null） */
export interface ParsedResumeContacts {
  phone: string | null;
  email: string | null;
}

/** 简历解析元信息：原始文本与各关键字段的证据/置信度 */
export interface ParsedResumeMeta {
  /** PDF 提取的原始文本，供前端做原文对照 */
  rawText: string;
  fields: {
    name: FieldEvidence;
    education: FieldEvidence;
    cohort: FieldEvidence;
    targetDirections: FieldEvidence;
    preferredCities: FieldEvidence;
    skills: FieldEvidence;
  };
}

/** 简历确定性解析产物（JSON / PDF 双入口同构） */
export interface ParsedResume {
  parserVersion: string;
  /** 解析入口：json 档案或 pdf 上传 */
  entry: 'json' | 'pdf';
  basic: ParsedResumeBasic;
  skills: string[];
  experiences: ParsedExperience[];
  /** S14 新增可选字段：联系方式（PDF 真实版式入口填充，JSON 入口可不填） */
  contacts?: ParsedResumeContacts;
  documentSections?: Array<{ kind: string; title: string; body: string }>;
  /** S14 新增可选字段：原文与字段证据/置信度（PDF 真实版式入口填充） */
  meta?: ParsedResumeMeta;
}
