// 循岗 EvidPath · S4 文字面试题单确定性规则层（纯函数、零 IO、零随机）
// 纪律：
// 1) 题目骨架由 ParsedJobProfile + ParsedResume/档案事实确定性拼装，同输入 deep equal；
// 2) answerPoints 只允许由模板 + 简历已有事实（技能/经历/指标原文）+ JD 原句拼装，
//    禁止出现候选人不存在的技能、公司或指标；
// 3) evidenceQuote 必须是 JD 原文或候选人语料的真实子串；
// 4) 本模块不涉及语音、实时对话、ASR/TTS。
import { splitSentences } from '../parsers/jobParser.js';
import { INTERVIEW_GROUPS, INTERVIEW_LIMITS, PLAN_ENGINE_VERSION } from './planningConstants.js';

// 经历与岗位的词面相关度：命中的必备技能数
function matchedSkillsOf(exp, requiredSkills) {
  const text = `${exp.name}${exp.role}${exp.description}${exp.metrics.join('')}`;
  return requiredSkills.filter((skill) => text.includes(skill));
}

// 经历深挖题：优先相关经历，不足 expMin 用其余经历按原顺序补足，逐段覆盖
function pickExperiences(candidate, parsedJob) {
  const picked = candidate.experiences.filter(
    (exp) => matchedSkillsOf(exp, parsedJob.requiredSkills).length > 0,
  );
  for (const exp of candidate.experiences) {
    if (picked.length >= INTERVIEW_LIMITS.expMin) break;
    if (!picked.includes(exp)) picked.push(exp);
  }
  return picked.slice(0, INTERVIEW_LIMITS.expMax);
}

// ---- 题组 1：JD 职责题（≥3）----
function buildJdQuestions(job, candidate, parsedJob) {
  const points = [...parsedJob.responsibilityPoints];
  for (const req of parsedJob.requirementPoints) {
    if (points.length >= INTERVIEW_LIMITS.jdMin) break;
    if (!points.includes(req)) points.push(req);
  }
  // 极端情况下职责/要求句仍不足，用 JD 整句兜底，保证题量下限
  for (const sentence of splitSentences(job.jdRawText)) {
    if (points.length >= INTERVIEW_LIMITS.jdMin) break;
    if (!points.includes(sentence)) points.push(sentence);
  }

  return points.slice(0, INTERVIEW_LIMITS.jdMax).map((point, index) => {
    const hitSkill = candidate.skills.find((skill) => point.includes(skill));
    const answerPoints = [
      '先复述并对齐这条 JD 职责的口径与关键环节，确认与面试官理解一致（JD 原文见本题证据引用）。',
      hitSkill
        ? `用你已掌握的「${hitSkill}」作为承接抓手，按「背景-动作-量化结果」对应到真实经历讲述。`
        : `从你最接近的真实经历「${candidate.experiences[0].name}」切入，只讲简历中已有的职责与数据。`,
      '不承诺简历技能清单之外的工具，不编造未参与过的项目。',
    ];
    return {
      questionId: `jd-${job.id}-${index + 1}`,
      questionType: 'jd职责',
      stem:
        `【JD 职责】针对「${point}」，请说明你接手后会如何拆解第一步工作，以及用什么指标验收结果。`,
      intent: '考察对岗位职责的理解深度、承接路径与结果验收意识，应答必须落到本人真实经历。',
      answerPoints,
      evidenceQuote: point,
    };
  });
}

// ---- 题组 2：经历深挖题（≥3，逐段覆盖相关经历）----
function buildExperienceQuestions(job, candidate, parsedJob) {
  return pickExperiences(candidate, parsedJob).map((exp, index) => {
    const answerPoints = [
      `职责边界严格按简历原文陈述：${exp.description}`,
      `量化结果先讲口径再报数字，例如：${exp.metrics[0]}`,
      exp.metrics[1]
        ? `再补一个可交叉核验的数字：${exp.metrics[1]}`
        : '主动说明数据来源与清洗过程，体现口径治理意识。',
    ];
    return {
      questionId: `exp-${job.id}-${index + 1}`,
      questionType: '经历深挖',
      stem:
        `【经历深挖】请完整复盘「${exp.name}」（${exp.period}）：你具体负责什么、最难的判断是什么、量化结果是怎么算出来的。`,
      intent: `考察这段${exp.kind}经历的真实参与度、指标口径与可解释性，识别夸大与背书。`,
      answerPoints,
      // 与 buildCandidateCorpus 的经历抬头行格式一致，保证是语料真实子串
      evidenceQuote: `【${exp.kind}】${exp.name}｜${exp.role}｜${exp.period}`,
    };
  });
}

// 候选人稳定交付证据池：只取简历真实指标，按风险题序号轮换
function buildStabilityPool(candidate) {
  return candidate.experiences
    .flatMap((exp) => exp.metrics)
    .filter((metric) => /100%|率|下降|提升|压缩|降至/.test(metric));
}

// ---- 题组 3：风险压力题（按风险线索 1–3 题，无线索给 1 道通用适配题）----
function buildRiskQuestions(job, candidate, parsedJob) {
  // S2 词典的多个关键词可能命中同一句 JD（如驻场/出差、计件/面议），
  // 在 S4 层按 evidence 去重，避免题干雷同；不改动 S2 解析产物。
  const clues = [];
  for (const clue of parsedJob.riskClues) {
    if (!clues.some((item) => item.evidence === clue.evidence)) clues.push(clue);
  }
  const pickedClues = clues.slice(0, INTERVIEW_LIMITS.riskMax);

  if (clues.length === 0) {
    const fallbackQuote =
      parsedJob.responsibilityPoints[0] ?? splitSentences(job.jdRawText)[0] ?? job.jdRawText;
    return [
      {
        questionId: `risk-${job.id}-1`,
        questionType: '风险压力',
        stem: '【风险压力】如果入职后发现实际工作内容与 JD 描述存在偏差，你会如何处理？',
        intent: '考察预期管理与沟通成熟度，以及在信息不充分时的决策方式。',
        answerPoints: [
          '先按 JD 原文核对偏差范围，保留沟通记录，不凭情绪做判断。',
          `用你已有的协作经历说明处理方式：${candidate.experiences[0].description}`,
          '主动与直属上级对齐职责口径与考核预期，再决定是否调整投递选择。',
        ],
        evidenceQuote: fallbackQuote,
      },
    ];
  }

  const stabilityPool = buildStabilityPool(candidate);
  return pickedClues.map((clue, index) => ({
    questionId: `risk-${job.id}-${index + 1}`,
    questionType: '风险压力',
    stem:
      `【风险压力】JD 写明「${clue.evidence}」。你如何评估这一安排？入职前你会向对方确认哪三个问题？`,
    intent: '考察风险识别成熟度：能否基于证据提问，而不是情绪化接受或拒绝。',
    answerPoints: [
      '先复述 JD 原文中的该风险点，确认理解一致（风险原文见本题证据引用）。',
      `用已有交付事实证明适配性，例如：${stabilityPool[index % stabilityPool.length]}`,
      '把开放风险变成可核验问题（频率、比例、考核规则、薪资口径），不当场承诺无法兑现的条件。',
    ],
    evidenceQuote: clue.evidence,
  }));
}

/**
 * 题单规则层主入口：题目骨架确定性拼装，LLM 后续只润色题干与考察意图。
 * 同输入必须 deep equal（由 Vitest 锁死）。
 */
export function buildInterviewRuleBase({ job, candidate, parsedJob }) {
  const builders = {
    jd职责: () => buildJdQuestions(job, candidate, parsedJob),
    经历深挖: () => buildExperienceQuestions(job, candidate, parsedJob),
    风险压力: () => buildRiskQuestions(job, candidate, parsedJob),
  };
  const groups = INTERVIEW_GROUPS.map(({ groupType, title }) => ({
    groupType,
    title,
    questions: builders[groupType](),
  }));

  return {
    id: `INTERVIEW-${job.id}`,
    jobId: job.id,
    candidateId: candidate.id,
    engineVersion: PLAN_ENGINE_VERSION,
    groups,
  };
}
