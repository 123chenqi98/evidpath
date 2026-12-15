// S7 求职决策 Agent 集群编排器（纯函数、无状态、可单测）。
// 纪律：
// - 只 import 复用 S2–S5 既有引擎，不重写任何引擎逻辑，不持有可变状态；
// - 不调任何写接口，追踪官只产出建议，真正建单仍走 POST /api/applications；
// - 底层引擎异常一律捕获为 status:'failed'，绝不向上抛 500；非法 stageKey 才抛带 code 的错误；
// - 证据只能引用引擎产出的 jdQuote/candidateQuote/sourceQuote/evidenceQuote 原文，禁止杜撰。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseJobProfile } from '../parsers/jobParser.js';
import { parseResumeFromJson } from '../parsers/resumeParser.js';
import { getMatch, isLlmConfigured } from '../scoring/llmClient.js';
import { getPlan, getInterview } from '../planning/planningLlmClient.js';
import { isValidStatus } from '../applications/statusMachine.js';
import { CLUSTER_STAGES, CLUSTER_ENGINE_VERSION, STAGE_RESPONSIBILITY } from './clusterConstants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');

// 学历层次有序表，与 scoring/ruleEngine.js 同口径，仅用于筛选官硬门槛比较
const EDUCATION_RANK = { 大专: 1, 本科: 2, 硕士: 3, 博士: 4 };

/** 集群业务错误：code 供路由映射 HTTP 状态（unknown_cluster_stage → 400） */
export class ClusterStageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ClusterStageError';
    this.code = code;
  }
}

// 默认引擎装配：生产路由直接使用；测试可注入替身模拟异常，不改写任何引擎文件
const defaultEngines = {
  parseJobProfile,
  parseResumeFromJson,
  getMatch,
  getPlan,
  getInterview,
};

function loadDefaultJobs() {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'jobs.json'), 'utf-8'));
}

function loadDefaultCandidate() {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'candidate.json'), 'utf-8'));
}

// 在 JD 原文中找包含关键词的第一个整句，找不到回退首个整句（保证引用是真实子串）
function findSentence(rawText, keyword) {
  const sentences = rawText
    .split(/[。；;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return sentences.find((s) => keyword && s.includes(keyword)) ?? sentences[0] ?? rawText;
}

/** 蓝图：五阶段顺序、角色名、门禁标记与一句话职责 */
export function getBlueprint() {
  return {
    engineVersion: CLUSTER_ENGINE_VERSION,
    stages: CLUSTER_STAGES.map((stage) => ({
      ...stage,
      responsibility: STAGE_RESPONSIBILITY[stage.stageKey],
    })),
  };
}

// ---- 阶段一：筛选官（S2 解析器，硬门槛核对）----
async function runScreen(job, candidate, engines) {
  const parsedJob = engines.parseJobProfile(job);
  const parsedResume = engines.parseResumeFromJson(candidate);

  const candidateEduRank = EDUCATION_RANK[candidate.education] ?? 0;
  const requiredEduRank = EDUCATION_RANK[job.educationRequired] ?? 0;
  const checks = [
    {
      gate: 'education',
      label: '学历门槛',
      required: job.educationRequired,
      actual: candidate.education,
      pass: candidateEduRank >= requiredEduRank,
      jdQuote: findSentence(job.jdRawText, job.educationRequired),
      candidateQuote: `学历：${candidate.education}`,
    },
    {
      gate: 'cohort',
      label: '毕业届别',
      required: job.cohortRequired,
      actual: candidate.cohort,
      pass: candidate.cohort === job.cohortRequired,
      jdQuote: findSentence(job.jdRawText, job.cohortRequired),
      candidateQuote: `届别：${candidate.cohort}`,
    },
    {
      gate: 'city',
      label: '工作城市',
      required: job.city,
      actual: candidate.preferredCities.join('、'),
      pass: candidate.preferredCities.includes(job.city),
      jdQuote: findSentence(job.jdRawText, job.city),
      candidateQuote: `偏好城市：${candidate.preferredCities.join('、')}`,
    },
  ];

  const output = {
    parserVersion: parsedJob.parserVersion,
    resumeParserVersion: parsedResume.parserVersion,
    checks,
    allPassed: checks.every((item) => item.pass),
    hardGates: parsedJob.hardGates,
  };
  const evidenceRefs = checks.map((item) => ({
    refKey: `screen-${item.gate}`,
    source: 'dual',
    label: item.label,
    locator: `output.checks.${item.gate}`,
    jdQuote: item.jdQuote,
    candidateQuote: item.candidateQuote,
    jdQuoteCount: 1,
    candidateQuoteCount: 1,
  }));

  return {
    output,
    evidenceRefs,
    // 解析器本身确定性在线，但集群统一口径：无 LLM 密钥时整体标记离线快照
    degraded: !isLlmConfigured(),
    degradeReason: isLlmConfigured() ? null : 'llm_not_configured',
  };
}

// ---- 阶段二：诊断官（S3 五维混合评分）----
async function runDiagnose(job, candidate, engines) {
  const parsedJob = engines.parseJobProfile(job);
  const parsedResume = engines.parseResumeFromJson(candidate);
  const match = await engines.getMatch({ job, candidate, parsedJob, parsedResume });

  const evidenceRefs = match.result.dimensions.map((dimension, index) => ({
    refKey: `diagnose-${dimension.dimension}`,
    source: 'dual',
    label: dimension.dimension,
    locator: `output.dimensions[${index}]`,
    jdQuote: dimension.jdQuote,
    candidateQuote: dimension.candidateQuote,
    jdQuoteCount: 1,
    candidateQuoteCount: 1,
  }));

  return {
    output: match.result,
    evidenceRefs,
    degraded: match.degraded,
    degradeReason: match.degradeReason,
  };
}

// ---- 阶段三：规划官（S4 四步定向方案）----
async function runPlan(job, candidate, engines) {
  const parsedJob = engines.parseJobProfile(job);
  const parsedResume = engines.parseResumeFromJson(candidate);
  const match = await engines.getMatch({ job, candidate, parsedJob, parsedResume });
  const plan = await engines.getPlan({
    job,
    candidate,
    parsedJob,
    parsedResume,
    matchResult: match.result,
  });

  const evidenceRefs = plan.result.steps.flatMap((step) =>
    step.items.map((item) => ({
      refKey: `plan-${item.actionId}`,
      source: item.sourceField === 'jdQuote' ? 'jd' : item.sourceField === 'candidateQuote' ? 'candidate' : 'deduction',
      label: item.actionType,
      locator: `output.steps.${step.stepKey}.items.${item.actionId}.sourceQuote`,
      quote: item.sourceQuote,
      quoteCount: 1,
    })),
  );

  return {
    output: plan.result,
    evidenceRefs,
    degraded: plan.degraded,
    degradeReason: plan.degradeReason,
  };
}

// ---- 阶段四：面试官（S4 文字题单）----
async function runInterview(job, candidate, engines) {
  const parsedJob = engines.parseJobProfile(job);
  const interview = await engines.getInterview({ job, candidate, parsedJob });

  const evidenceRefs = interview.result.groups.flatMap((group) =>
    group.questions.map((question) => ({
      refKey: `interview-${question.questionId}`,
      source: 'jd',
      label: question.questionType,
      locator: `output.groups.${group.groupType}.questions.${question.questionId}.evidenceQuote`,
      quote: question.evidenceQuote,
      quoteCount: 1,
    })),
  );

  return {
    output: interview.result,
    evidenceRefs,
    degraded: interview.degraded,
    degradeReason: interview.degradeReason,
  };
}

// ---- 阶段五：追踪官（只读建议，不调写接口；状态名必须来自 statusMachine 合法集合）----
async function runTrack(job, candidate, engines) {
  const parsedJob = engines.parseJobProfile(job);
  const parsedResume = engines.parseResumeFromJson(candidate);
  const match = await engines.getMatch({ job, candidate, parsedJob, parsedResume });
  const result = match.result;

  const suggestedStatus = '待投递';
  if (!isValidStatus(suggestedStatus)) {
    throw new ClusterStageError('illegal_suggested_status', `追踪官建议了非法状态名：${suggestedStatus}`);
  }

  const d5 = result.dimensions.find((dimension) => dimension.dimension === 'd5RiskFit');
  const riskReminders = [
    ...result.riskTags.map((tag) => `风险标签「${tag}」需在面试或沟通中核验口径`),
    ...(d5 ? d5.deductions : []),
  ];
  const suggestJoin = result.decision !== '不建议';
  const suggestedNote = [
    `决策集群追踪建议：诊断档位「${result.decision}」，总分 ${result.totalScore}`,
    result.riskTags.length > 0 ? `风险标签：${result.riskTags.join('、')}` : '未命中风险标签',
    '以「待投递」初始态入看板，按投递状态机逐步推进',
  ].join('；');

  const output = {
    decision: result.decision,
    totalScore: result.totalScore,
    riskTags: [...result.riskTags],
    recommendation: {
      suggestJoin,
      suggestedStatus,
      suggestedNote,
      riskReminders,
    },
  };

  const evidenceRefs = [
    {
      refKey: 'track-summary',
      source: 'summary',
      label: '诊断总结',
      locator: 'diagnose.output.summary',
      quote: result.summary,
      quoteCount: 1,
    },
  ];
  if (d5) {
    evidenceRefs.push(
      {
        refKey: 'track-d5-jd',
        source: 'jd',
        label: 'D5 风险适配 JD 原文',
        locator: 'diagnose.output.dimensions[d5RiskFit].jdQuote',
        quote: d5.jdQuote,
        quoteCount: 1,
      },
      {
        refKey: 'track-d5-candidate',
        source: 'candidate',
        label: 'D5 风险适配简历原文',
        locator: 'diagnose.output.dimensions[d5RiskFit].candidateQuote',
        quote: d5.candidateQuote,
        quoteCount: 1,
      },
    );
  }

  return {
    output,
    evidenceRefs,
    degraded: match.degraded,
    degradeReason: match.degradeReason,
  };
}

const STAGE_RUNNERS = {
  screen: runScreen,
  diagnose: runDiagnose,
  plan: runPlan,
  interview: runInterview,
  track: runTrack,
};

/**
 * 跑单阶段。后端无状态、幂等，重复跑同一阶段结果一致。
 * 非法 stageKey 抛 ClusterStageError（路由映射 400）；
 * 底层引擎异常捕获为 status:'failed'，绝不向上抛 500，可再次调用重跑。
 * @returns {Promise<{stageKey:string, role:string, status:'done'|'failed', degraded:boolean, degradeReason:string|null, output:object|null, evidenceRefs:Array, error?:object}>}
 */
export async function runStage({ job, candidate, stageKey, engines = defaultEngines }) {
  const meta = CLUSTER_STAGES.find((stage) => stage.stageKey === stageKey);
  if (!meta) {
    throw new ClusterStageError('unknown_cluster_stage', `未知集群阶段：${String(stageKey)}`);
  }

  try {
    const settled = await STAGE_RUNNERS[stageKey](job, candidate, engines);
    return {
      stageKey,
      role: meta.role,
      status: 'done',
      degraded: settled.degraded,
      degradeReason: settled.degradeReason,
      output: settled.output,
      evidenceRefs: settled.evidenceRefs,
    };
  } catch (err) {
    return {
      stageKey,
      role: meta.role,
      status: 'failed',
      degraded: true,
      degradeReason: 'stage_engine_error',
      output: null,
      evidenceRefs: [],
      error: {
        code: err?.code || 'stage_engine_error',
        message: err?.message || '阶段引擎执行失败',
      },
    };
  }
}

/**
 * 聚合五阶段产物为岗位备战包。jobs/candidate/engines/now 均可注入，保证可单测、可复现。
 */
export async function buildBattlePack({
  jobId,
  jobs = loadDefaultJobs(),
  candidate = loadDefaultCandidate(),
  engines = defaultEngines,
  now = () => new Date().toISOString(),
}) {
  const job = jobs.find((item) => item.id === jobId);
  if (!job) {
    throw new ClusterStageError('job_not_found', `未知岗位 jobId：${jobId}`);
  }

  const stages = [];
  for (const meta of CLUSTER_STAGES) {
    // 顺序执行：后一阶段引用前一阶段产物语义，且避免并发缓存争用
    const result = await runStage({ job, candidate, stageKey: meta.stageKey, engines });
    stages.push(result);
  }

  const diagnose = stages.find((stage) => stage.stageKey === 'diagnose');
  const match = diagnose && diagnose.status === 'done' ? diagnose.output : null;

  return {
    jobId,
    jobTitle: job.title,
    candidateName: candidate.name,
    generatedAt: now(),
    engineVersion: CLUSTER_ENGINE_VERSION,
    overallDegraded: stages.some((stage) => stage.degraded),
    stages,
    decision: match ? match.decision : null,
    totalScore: match ? match.totalScore : null,
    summary: match ? match.summary : null,
  };
}

// ---- Markdown 渲染：确定性纯函数，同一 pack 连渲染两次结果必须逐字符一致 ----

function escapeTableCell(value) {
  return String(value ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|');
}

function inlineText(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ');
}

function stageHeading(order, role, title) {
  return `## ${order}. ${role} · ${title}`;
}

function renderScreen(stage) {
  if (stage.status !== 'done') {
    return [`> 本阶段执行失败：${stage.error?.message ?? '未知错误'}`, ''].join('\n');
  }
  const { checks, allPassed } = stage.output;
  const lines = checks.map(
    (item) =>
      `- ${item.label}：要求「${item.required}」／候选人「${item.actual}」→ **${item.pass ? '通过' : '未通过'}**`,
  );
  lines.push(`- 硬门槛总结论：**${allPassed ? '三项全部通过' : '存在未通过项'}**`);
  return lines.join('\n');
}

function renderDiagnose(stage) {
  if (stage.status !== 'done') {
    return `> 本阶段执行失败：${stage.error?.message ?? '未知错误'}`;
  }
  const match = stage.output;
  const lines = [
    `综合评分：**${match.totalScore} / 100**；决策档位：**${match.decision}**`,
    `风险标签：${match.riskTags.length > 0 ? match.riskTags.join('、') : '未命中风险线索'}`,
    '',
    '| 维度 | 权重 | 得分 | 结论 |',
    '| --- | --- | --- | --- |',
  ];
  for (const dimension of match.dimensions) {
    lines.push(
      `| ${escapeTableCell(dimension.dimension)} | ${Math.round(dimension.weight * 100)}% | ${dimension.score} | ${escapeTableCell(dimension.verdict)} |`,
    );
  }
  lines.push('', `总体结论：${inlineText(match.summary)}`);
  return lines.join('\n');
}

function renderPlan(stage) {
  if (stage.status !== 'done') {
    return `> 本阶段执行失败：${stage.error?.message ?? '未知错误'}`;
  }
  const lines = [];
  for (const step of stage.output.steps) {
    lines.push(`### ${step.title}（${step.items.length} 条动作）`);
    for (const item of step.items) {
      lines.push(
        `- [${item.actionType}｜优先级 #${item.priority}] ${inlineText(item.suggestion)}`,
        `  - 来源引用：「${inlineText(item.sourceQuote)}」`,
      );
    }
  }
  return lines.join('\n');
}

function renderInterview(stage) {
  if (stage.status !== 'done') {
    return `> 本阶段执行失败：${stage.error?.message ?? '未知错误'}`;
  }
  const lines = [];
  for (const group of stage.output.groups) {
    lines.push(`### ${group.title}（${group.questions.length} 题）`);
    group.questions.forEach((question, index) => {
      lines.push(
        `${index + 1}. ${inlineText(question.stem)}`,
        `   - 考察意图：${inlineText(question.intent)}`,
        `   - 证据引用：「${inlineText(question.evidenceQuote)}」`,
      );
    });
  }
  return lines.join('\n');
}

function renderTrack(stage) {
  if (stage.status !== 'done') {
    return `> 本阶段执行失败：${stage.error?.message ?? '未知错误'}`;
  }
  const { recommendation, decision, totalScore, riskTags } = stage.output;
  const lines = [
    `诊断档位：${decision}；总分：${totalScore}；风险标签：${riskTags.length > 0 ? riskTags.join('、') : '无'}`,
    `- 是否建议加入投递看板：**${recommendation.suggestJoin ? '建议' : '不建议'}**`,
    `- 建议初始状态：${recommendation.suggestedStatus}（投递状态机合法状态）`,
    `- 建议备注：${inlineText(recommendation.suggestedNote)}`,
  ];
  if (recommendation.riskReminders.length > 0) {
    lines.push('- 风险提醒：');
    for (const reminder of recommendation.riskReminders) {
      lines.push(`  - ${inlineText(reminder)}`);
    }
  }
  lines.push('- 集群只读，不会自动建单；需用户在成果交付区手动确认后才调用 POST /api/applications。');
  return lines.join('\n');
}

const STAGE_TITLES = {
  screen: '硬门槛核对',
  diagnose: '五维评分诊断',
  plan: '定向简历方案',
  interview: '文字版面试题单',
  track: '追踪与入看板建议',
};

const STAGE_RENDERERS = {
  screen: renderScreen,
  diagnose: renderDiagnose,
  plan: renderPlan,
  interview: renderInterview,
  track: renderTrack,
};

/** 证据章节：逐条列出各阶段 evidenceRefs 中的 jdQuote/candidateQuote/quote 原文 */
function renderEvidenceChapter(pack) {
  const lines = ['## 6. 原文证据索引（仅引用引擎产出的原文，未杜撰任何引用）'];
  for (const stage of pack.stages) {
    lines.push(`### ${stage.role}（${stage.stageKey}）`);
    if (stage.status !== 'done' || stage.evidenceRefs.length === 0) {
      lines.push('- 本阶段无可用证据引用。');
      continue;
    }
    stage.evidenceRefs.forEach((ref, index) => {
      const head = `${index + 1}. [${ref.refKey}] ${ref.label ?? ''}（定位：${ref.locator}）`;
      lines.push(head);
      if (typeof ref.jdQuote === 'string') {
        lines.push(`   - JD 原文：「${inlineText(ref.jdQuote)}」`);
      }
      if (typeof ref.candidateQuote === 'string') {
        lines.push(`   - 简历原文：「${inlineText(ref.candidateQuote)}」`);
      }
      if (typeof ref.quote === 'string') {
        lines.push(`   - 原文引用：「${inlineText(ref.quote)}」`);
      }
    });
  }
  return lines.join('\n');
}

/**
 * 把备战包渲染为 Markdown 字符串（确定性纯函数）。
 * 包含：一级标题、五阶段二级标题、五维评分表、证据章节、追踪建议、数据来源页脚。
 */
export function renderBattlePackMarkdown(pack) {
  const blocks = [];
  blocks.push(`# ${pack.jobTitle} · 岗位备战包（候选人：${pack.candidateName}）`);
  blocks.push(
    `> 引擎版本：${pack.engineVersion}；决策档位：${pack.decision ?? '暂无'}；综合评分：${pack.totalScore ?? '暂无'}；结论由确定性规则层生成，未配置模型时不含语义模型输出。`,
  );

  pack.stages.forEach((stage, index) => {
    blocks.push(stageHeading(index + 1, stage.role, STAGE_TITLES[stage.stageKey]));
    blocks.push(STAGE_RENDERERS[stage.stageKey](stage));
  });

  blocks.push(renderEvidenceChapter(pack));
  blocks.push(
    ['---', '', '> 岗位信息来自 27届网申汇总表，证据引用均取自 JD 原文与候选人档案原文；投递请以招聘方页面为准。'].join(
      '\n',
    ),
  );

  return `${blocks.join('\n\n')}\n`;
}
