// 表 1 · jobs：真实招聘记录（校招与实习）的岗位目录视图
import type {
  CampusRecruitType,
  EducationLevel,
  GraduationCohort,
  JobDirection,
  SeedSource,
} from './common';

/** S16 多源聚合：岗位来源归属（可选字段，缺省时按既有外观渲染） */
export interface JobOrigin {
  /** 来源归属：聚合目录中的真实快照岗位（remote）或测试夹具岗位（seed） */
  kind: 'seed' | 'remote';
  /** 来源展示名，如「27届网申汇总表」 */
  sourceLabel: string;
  /** 远程快照时间（ISO 字符串），夹具岗位可不填 */
  snapshotAt?: string;
  /** 真实投递外链 */
  applyUrl?: string | null;
  /** 公告原文链接 */
  announcementUrl?: string | null;
  /** 投递截止时间原文 */
  deadline?: string | null;
  /** S56 远程岗位原始字段：行业（来自快照，缺省 null） */
  industry?: string | null;
  /** S56 企业性质（央国企/民企等，来自快照，缺省 null） */
  companyNature?: string | null;
  /** S56 公告备注原文（缺省 null） */
  note?: string | null;
  /** S56 快照内更新时间（ISO 字符串，缺省 null） */
  updatedAt?: string | null;
}

export interface Job {
  /** 岗位 id，真实记录形如 AJOB-reczz28kXe6lEQjY */
  id: string;
  /** 招聘企业名 */
  company: string;
  /** 岗位名 */
  title: string;
  /** 工作城市 */
  city: string;
  /** 学历门槛；快照未注明时为「未注明」 */
  educationRequired: EducationLevel | '未注明';
  /** 毕业届别要求，如「2027 届」「27届」 */
  cohortRequired: GraduationCohort;
  /** 岗位方向 */
  direction: JobDirection | '其他';
  /** 校招批次或飞书原表的实习类别 */
  recruitType: CampusRecruitType | '实习' | '日常实习' | '暑期实习' | '寒假实习' | '转正实习';
  /** JD 原文：由快照真实字段按固定模板拼接，作为证据链回溯来源 */
  jdRawText: string;
  /** 职责摘要（只从原文派生，无可派生内容时为空数组） */
  responsibilitySummary: string[];
  /** 要求摘要（只从原文派生，无可派生内容时为空数组） */
  requirementSummary: string[];
  /** 必备技能（只从原文关键词派生，无可派生内容时为空数组） */
  requiredSkills: string[];
  /** 加分技能（只从原文派生，无可派生内容时为空数组） */
  preferredSkills: string[];
  /** 风险线索（从原文关键词派生，如截止未注明） */
  riskClues: string[];
  /** 来源标注（真实快照恒 isFictional=false） */
  source: SeedSource;
  /** S16 来源归属：真实快照岗装配 remote，测试夹具岗装配 seed */
  origin?: JobOrigin;
}

/**
 * S56 GET /api/jobs/stats 响应：
 * 官方统计口径（companies / positions）与当前快照实测口径（campus2027 / bachelorReachable /
 * browsableRecords）分列，页面必须区分展示，不得把 companies 标成岗位数。
 */
export interface JobStatsResponse {
  source: 'catalog_stats';
  /** 数据来源名，如「27届网申汇总表」 */
  sourceLabel: string;
  /** 快照时间（ISO 字符串） */
  snapshotAt: string | null;
  /** 快照版本号 */
  snapshotRev: number | null;
  /** 官方口径：收录公司数 */
  companies: number;
  /** 官方口径：收录岗位数（一条公告可含多个职位，故大于可浏览记录数） */
  positions: number;
  /** 官方数字是否来自 data/catalog-stats.json；false 表示已降级为快照实测 */
  officialSource: boolean;
  /** true 表示官方统计文件缺失或目录降级 */
  degraded: boolean;
  /** 实测口径：届别命中 2027 / 27届 的记录数 */
  campus2027: number;
  /** 实测口径：学历门槛 ≤ 本科的记录数 */
  bachelorReachable: number;
  /** 实测口径：当前可浏览的真实记录数 */
  browsableRecords: number;
  /** 四个口径的一句话定义 */
  definitions: {
    companies: string;
    positions: string;
    campus2027: string;
    bachelorReachable: string;
  };
}
