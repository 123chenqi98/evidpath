// 循岗 EvidPath · S3 离线 fixture 生成器
// 规则：D1/D2/D4 由 ruleEngine 真实产出；D3/D5 的叙述为人工撰写的示范文本，
// 但所有 jdQuote / candidateQuote 必须分别是 JD 原文与候选人语料的真实子串，生成时强校验。
// 用法：npm run gen:fixtures
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jobs from '../data/jobs.json' with { type: 'json' };
import candidate from '../data/candidate.json' with { type: 'json' };
import { parseJobProfile } from '../server/parsers/jobParser.js';
import { parseResumeFromJson } from '../server/parsers/resumeParser.js';
import {
  ENGINE_VERSION,
  DIMENSION_ORDER,
  DIMENSION_WEIGHT,
} from '../server/scoring/scoringConstants.js';
import {
  buildCandidateCorpus,
  buildRuleBase,
  computeTotal,
  decide,
} from '../server/scoring/ruleEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, '../server/scoring/fixtures');

// 人工撰写的 D3/D5 示范叙述（禁止与种子事实矛盾；引用均为原文子串）
const NARRATIVES = {
  'JOB-001': {
    summary:
      '候选人与云帆零售数据分析岗高度契合：同名企业的数据分析实习已完整复刻取数口径治理、FineBI 看板与促销复盘职责，硬门槛全部通过；仅需在面试确认偶发晚间值班的实际频率。',
    d3: {
      score: 88,
      verdict: '满足',
      rationale: 'LLM 语义：实习职责与 JD 主营职责逐条对应，且含同行业零售场景。',
      jdQuote:
        '主要工作包括：承接业务方取数需求并维护统一指标口径，搭建与迭代 FineBI 经营看板，针对促销活动完成事前测算、事中监控与事后复盘，用数据识别备货损耗与会员流失问题并提出可落地建议',
      candidateQuote:
        '负责连锁门店经营日报与促销活动复盘，用 SQL 重构取数口径并搭建 FineBI 经营看板，支撑运营周会决策。',
      deductions: ['会员流失专题仅在促销复盘中部分涉及，未独立负责过完整留存治理项目'],
    },
    d5: {
      rationale: 'LLM 叙述：仅命中「偶发晚间值班」一条强度线索，候选人实习节奏稳定、交付准时，适配度较高。',
      jdQuote: '岗位实行导师带教制，入职后有三个月系统培训，能接受零售行业月度节奏与偶发晚间值班安排',
      candidateQuote: '将问卷清洗耗时从每场 3 小时降至 40 分钟，简报准时交付率 100%',
      deductions: ['偶发晚间值班的实际频率需向在职者确认'],
    },
  },
  'JOB-002': {
    summary:
      '该岗位硕士为硬性门槛，候选人本科学历无法通过初筛，建议不投递；其技能清单虽含 Prompt 工程与 RAG，但缺乏论文、竞赛奖项与完整 LLM 应用项目，研究型导向 mismatch 明显。',
    d3: {
      score: 62,
      verdict: '部分满足',
      rationale: 'LLM 语义：技能层具备 LLM/Prompt/RAG 基础，但经历中无大模型应用落地，相关度停留在工具认知。',
      jdQuote:
        '你将参与 RAG 知识库评测集构建、Prompt 效果对比实验、LLM 输出质量的归因分析，并与算法工程师共同定义可量化的评测指标',
      candidateQuote: '技能清单：SQL、Python、pandas、Excel、FineBI、Tableau、数据可视化、A/B 测试、描述性统计、回归分析、LLM Prompt 工程、RAG 基础应用',
      deductions: ['无完整 LLM 应用项目，无论文或高水平算法竞赛成果'],
    },
    d5: {
      rationale: 'LLM 叙述：提前批节奏快且含入职前四周预研任务，候选人在校课程并行下时间投入压力较大。',
      jdQuote: '本岗为提前批招聘，流程短、节奏快，面试包含现场方案设计与代码环节，录用者需在入职前完成为期四周的线上预研任务',
      candidateQuote: '组织 4 人小组完成 8 组 A/B 实验，核心复购率提升 3.2 个百分点',
      deductions: ['入职前四周预研任务与学业安排可能冲突，需提前评估'],
    },
  },
  'JOB-003': {
    summary:
      '候选人具备 BI 看板搭建、指标口径治理与业务培训的直接经验，技能覆盖完整且城市意愿包含深圳，匹配度高；主要待确认项是大版本上线期加班强度，且无游戏行业经验。',
    d3: {
      score: 84,
      verdict: '满足',
      rationale: 'LLM 语义：FineBI 看板、指标口径与跨团队培训经历与 JD 职责双向对应，缺游戏行业领域知识。',
      jdQuote:
        '你将负责玩家行为指标体系的搭建与维护，使用 Tableau 与自研 BI 平台产出留存、付费、活动效果等主题看板，并在业务侧推广看板使用、培训一线同学自助取数',
      candidateQuote: '负责连锁门店经营日报与促销活动复盘，用 SQL 重构取数口径并搭建 FineBI 经营看板，支撑运营周会决策。',
      deductions: ['无游戏行业经验，DAU/ARPU 等行业指标口径需入职后补齐'],
    },
    d5: {
      rationale: 'LLM 叙述：仅一条上线期加班线索，候选人有稳定交付记录，抗压证据充分但强度仍需核实。',
      jdQuote: '我们提供双周一次的内部分享与一年期轮岗培养，但业务快速迭代、结果导向，大版本上线期间需要配合项目节奏加班，欢迎抗压能力强、愿意深耕 BI 方向的同学加入',
      candidateQuote: '将问卷清洗耗时从每场 3 小时降至 40 分钟，简报准时交付率 100%',
      deductions: ['大版本上线期加班频率未量化，需向在职者核实'],
    },
  },
  'JOB-004': {
    summary:
      '硕士门槛与北京城市意愿双不满足，且岗位要求 Java/Scala 数仓工程能力，候选人技能栈以分析型 SQL/Python 为主，错位明显，建议放弃；另有长期客户驻场风险。',
    d3: {
      score: 45,
      verdict: '缺失',
      rationale: 'LLM 语义：经历集中在数据分析与可视化，无数仓/数据管道/工程化项目，与岗位职责重合度低。',
      jdQuote:
        '你将使用 Java 与 Scala 维护离线数仓的批处理链路，参与实时特征平台建设，并为风控模型团队提供稳定、可回溯的数据供给',
      candidateQuote: '基于脱敏的课堂出勤与作业数据，用 Python 构建挂科风险预测规则，并输出可解释的预警名单给辅导员。',
      deductions: ['无 Java/Scala 工程能力，无 Hadoop/Spark/数仓项目经验'],
    },
    d5: {
      rationale: 'LLM 叙述：命中驻场、出差、考核三条线索，且驻场比例未量化，与候选人期望的稳定城市发展存在冲突。',
      jdQuote: '由于服务金融客户，部分项目需长期驻客户现场开发，出差与驻场比例将在终面沟通',
      candidateQuote: '累计处理 26 场活动、4200 余份问卷数据',
      deductions: ['长期客户驻场与出差比例 JD 未量化，终面必须确认'],
    },
  },
  'JOB-005': {
    summary:
      '学历届别门槛通过且候选人具备报表制作与数据整理的对口经验，但成都不在其偏好城市，且培训生定岗与计件薪酬机制存在不确定性，能力高于岗位定位，需谨慎评估成长性。',
    d3: {
      score: 72,
      verdict: '部分满足',
      rationale: 'LLM 语义：校园数据部的报表/简报经验与交付中心职责对口，但候选人能力栈明显超出培训生训练营范围。',
      jdQuote: '考核通过后分配至交付中心，面向中小企业客户提供报表制作与数据整理服务',
      candidateQuote: '负责社团活动报名与满意度数据的回收、清洗与可视化，按月产出活动质量简报。',
      deductions: ['训练营内容（Excel/SQL 基础）对候选人偏浅，岗位成长天花板需当面确认'],
    },
    d5: {
      rationale: 'LLM 叙述：命中计件、面议、考核定岗三条线索，薪资口径模糊且定岗结果强绑定考核。',
      jdQuote: '薪资结构为基础薪资加项目计件奖金，具体区间面议',
      candidateQuote: '将人工 4 小时的日报取数压缩至 20 分钟，月报口径出错率从 9% 降至 1%',
      deductions: ['薪资区间未标注、计件奖金口径模糊，定岗结果与考核强绑定'],
    },
  },
};

function assertSubstring(quote, corpus, label, jobId) {
  if (!corpus.includes(quote)) {
    throw new Error(`[${jobId}] ${label} 不是原文子串：${quote.slice(0, 40)}…`);
  }
}

fs.mkdirSync(FIXTURE_DIR, { recursive: true });

for (const job of jobs) {
  const parsedJob = parseJobProfile(job);
  const parsedResume = parseResumeFromJson(candidate);
  const base = buildRuleBase({ job, candidate, parsedJob, parsedResume });
  const narrative = NARRATIVES[job.id];
  const candidateCorpus = buildCandidateCorpus(candidate);

  // 证据强校验
  assertSubstring(narrative.d3.jdQuote, job.jdRawText, 'd3.jdQuote', job.id);
  assertSubstring(narrative.d3.candidateQuote, candidateCorpus, 'd3.candidateQuote', job.id);
  assertSubstring(narrative.d5.jdQuote, job.jdRawText, 'd5.jdQuote', job.id);
  assertSubstring(narrative.d5.candidateQuote, candidateCorpus, 'd5.candidateQuote', job.id);

  const d3 = {
    dimension: 'd3Experience',
    weight: DIMENSION_WEIGHT.d3Experience,
    layer: 'llm',
    rationale: narrative.d3.rationale,
    score: narrative.d3.score,
    verdict: narrative.d3.verdict,
    jdQuote: narrative.d3.jdQuote,
    candidateQuote: narrative.d3.candidateQuote,
    deductions: narrative.d3.deductions,
  };

  const d5 = {
    dimension: 'd5RiskFit',
    weight: DIMENSION_WEIGHT.d5RiskFit,
    layer: 'hybrid',
    rationale: narrative.d5.rationale,
    score: base.d5Signal.score,
    verdict: base.d5Signal.score >= 85 ? '满足' : '部分满足',
    jdQuote: narrative.d5.jdQuote,
    candidateQuote: narrative.d5.candidateQuote,
    deductions: narrative.d5.deductions,
  };

  const byKey = {
    d1HardGate: base.d1,
    d2Skill: base.d2,
    d3Experience: d3,
    d4Quantitative: base.d4,
    d5RiskFit: d5,
  };
  const dimensions = DIMENSION_ORDER.map((key) => byKey[key]);
  const totalScore = computeTotal(dimensions);

  const result = {
    id: `MATCH-${job.id}`,
    jobId: job.id,
    candidateId: candidate.id,
    engineVersion: ENGINE_VERSION,
    dimensions,
    totalScore,
    riskTags: base.d5Signal.riskTags,
    decision: decide(totalScore, base.d1.verdict),
    summary: narrative.summary,
  };

  const outPath = path.join(FIXTURE_DIR, `${result.id}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`[gen:fixtures] ${result.id} 总分 ${totalScore} 决策 ${result.decision} → ${path.relative(process.cwd(), outPath)}`);
}
