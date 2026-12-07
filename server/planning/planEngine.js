// 循岗 EvidPath · S4 定向简历方案确定性规则层（纯函数、零 IO、零随机）
// 纪律：
// 1) 步骤结构、优先级排序、证据关联全部确定性生成，同输入两次结果 deep equal；
// 2) 每条 PlanAction.sourceQuote 必须是所依据 DimensionScore 的
//    jdQuote / candidateQuote / deductions 字段原值（保证可在 MatchResult 中溯源）；
// 3) 只产出判断与改写方向，不代写整段简历，不建议写上候选人不会的技能。
import { NEAR_SKILL_MAP, PLAN_ACTION_TYPES, PLAN_ENGINE_VERSION, PLAN_STEPS } from './planningConstants.js';

const { express: EXPRESS, strengthen: STRENGTHEN, risk: RISK } = PLAN_ACTION_TYPES;

function dimOf(matchResult, dimension) {
  return matchResult.dimensions.find((d) => d.dimension === dimension);
}

// 失分加权：(100 - 维度分) × 维度权重，保留两位小数
function scoreLoss(dim) {
  return Math.round((100 - dim.score) * dim.weight * 100) / 100;
}

// 每个步骤独立的动作 id 生成器，创建顺序即同分时的稳定排序依据
function actionFactory(stepKey) {
  let seq = 0;
  return function next(partial) {
    seq += 1;
    return { actionId: `${stepKey}-a${seq}`, priority: 0, ...partial };
  };
}

// 步骤收口：
// - 普通步骤传入扁平数组，整体按 scoreLoss 降序（稳定排序，同分保持创建顺序）；
// - 第三步传入「按经历分组的嵌套数组」，先保留经历组顺序，组内再按 scoreLoss 降序，
//   保证每段相关经历的 3–5 条要点连续呈现、不被其他经历打散。
function finalizeStep(stepKey, title, input) {
  const groups = input.length > 0 && Array.isArray(input[0]) ? input : [input];
  const ordered = groups.flatMap((group) =>
    [...group].sort((a, b) => b.scoreLoss - a.scoreLoss),
  );
  return {
    stepKey,
    title,
    items: ordered.map((item, index) => ({ ...item, priority: index + 1 })),
  };
}

// ---- 第一步：硬门槛核对（消费 D1）----
function buildStep1(d1, job, candidate, next) {
  const items = [];
  const loss = scoreLoss(d1);

  if (d1.verdict === '硬伤') {
    items.push(
      next({
        actionType: RISK,
        suggestion:
          `D1 硬门槛判定为「硬伤」，触发一票否决：${d1.deductions.join('；')}。` +
          '该风险无法通过简历表达消除，循岗不提供粉饰建议，建议放弃该岗位，或先向 HR 确认是否存在特批通道。',
        basisDimension: 'd1HardGate',
        sourceField: 'deductions',
        sourceQuote: d1.deductions[0],
        scoreLoss: loss,
      }),
    );
  }

  for (const deduction of d1.deductions) {
    if (deduction.includes('学历')) {
      items.push(
        next({
          actionType: RISK,
          suggestion:
            `不可改变项：${deduction}。学历门槛无法在简历层面弥补，不要包装在读年级或培训经历，建议转向学历达标的岗位。`,
          basisDimension: 'd1HardGate',
          sourceField: 'deductions',
          sourceQuote: deduction,
          scoreLoss: loss,
        }),
      );
    } else if (deduction.includes('届别')) {
      items.push(
        next({
          actionType: RISK,
          suggestion:
            `不可改变项：${deduction}。届别属硬性筛选条件，无法通过简历措辞修正，建议核对批次后改投匹配届别的岗位。`,
          basisDimension: 'd1HardGate',
          sourceField: 'deductions',
          sourceQuote: deduction,
          scoreLoss: loss,
        }),
      );
    } else if (deduction.includes('城市')) {
      items.push(
        next({
          actionType: EXPRESS,
          suggestion:
            `可表达项：${deduction}。若你确实可以接受${job.city}，在简历抬头「求职意向」中明示「接受城市：${job.city}」；若不接受则不要投递，避免入职预期冲突。`,
          basisDimension: 'd1HardGate',
          sourceField: 'deductions',
          sourceQuote: deduction,
          scoreLoss: loss,
        }),
      );
    }
  }

  if (d1.deductions.length === 0) {
    items.push(
      next({
        actionType: EXPRESS,
        suggestion:
          `硬门槛（学历/届别/城市）全部满足：简历抬头继续明示「${candidate.education} · ${candidate.cohort} · 意向城市${candidate.preferredCities.join('、')}」，` +
          '与 JD 门槛保持同词，确保机筛与人工初筛直接命中。',
        basisDimension: 'd1HardGate',
        sourceField: 'candidateQuote',
        sourceQuote: d1.candidateQuote,
        scoreLoss: loss,
      }),
    );
  }

  return items;
}

// ---- 第二步：技能缺口补强（消费 D2 的 deductions 与 synonymSuggestions）----
function buildStep2(d2, parsedJob, candidate, next) {
  const items = [];
  const loss = scoreLoss(d2);

  const missingSkills = [];
  for (const line of d2.deductions) {
    const match = line.match(/^必备技能未覆盖：(.+)$/);
    if (match) {
      missingSkills.push(...match[1].split('、').map((s) => s.trim()).filter(Boolean));
    }
  }

  // 缺口技能：只给补强路径，禁止建议写上候选人不会的技能
  const gapQuote = missingSkills.length > 0 ? `必备技能未覆盖：${missingSkills.join('、')}` : null;
  for (const skill of missingSkills) {
    items.push(
      next({
        actionType: STRENGTHEN,
        suggestion:
          `「${skill}」是 JD 必备技能但不在你的技能清单中：不要在简历中虚报该技能；` +
          '投递前用真实的学习证据或可演示的小项目补强，或优先选择不强制要求该技能的岗位。',
        basisDimension: 'd2Skill',
        sourceField: 'deductions',
        sourceQuote: gapQuote,
        scoreLoss: loss,
      }),
    );
  }

  // 近义技能：静态映射 + 候选人真实拥有才输出，指导用 JD 原词体系如实呈现
  for (const skill of missingSkills) {
    const near = (NEAR_SKILL_MAP[skill] ?? []).filter((n) => candidate.skills.includes(n));
    if (near.length > 0) {
      items.push(
        next({
          actionType: EXPRESS,
          suggestion:
            `JD 要求「${skill}」，你的技能清单未直接出现该词，但已有可佐证的近义能力「${near.join('、')}」：` +
            `简历中如实呈现这些课程与项目事实来承接要求，不要直接把技能名改写成「${skill}」。`,
          basisDimension: 'd2Skill',
          sourceField: 'candidateQuote',
          sourceQuote: d2.candidateQuote,
          scoreLoss: loss,
        }),
      );
    }
  }

  // 防御性消费：若 D2 维度卡带 LLM 近义映射建议则逐条呈现（规则层产物不含此字段）
  for (const syn of d2.synonymSuggestions ?? []) {
    if (typeof syn === 'string' && syn.length > 0) {
      items.push(
        next({
          actionType: EXPRESS,
          suggestion:
            `近义技能映射建议：${syn}。仅按你真实掌握的工具与项目表述，不新增未掌握的技能名。`,
          basisDimension: 'd2Skill',
          sourceField: 'candidateQuote',
          sourceQuote: d2.candidateQuote,
          scoreLoss: loss,
        }),
      );
    }
  }

  // 已具备的必备技能：指导在简历中用 JD 原词呈现
  const matched = parsedJob.requiredSkills.filter((skill) => candidate.skills.includes(skill));
  for (const skill of matched) {
    items.push(
      next({
        actionType: EXPRESS,
        suggestion:
          `你已具备 JD 必备技能「${skill}」：在简历技能区与经历描述中沿用 JD 原词「${skill}」呈现，保证筛词系统与面试官都能直接命中。`,
        basisDimension: 'd2Skill',
        sourceField: 'candidateQuote',
        sourceQuote: d2.candidateQuote,
        scoreLoss: loss,
      }),
    );
  }

  return items;
}

// 经历与岗位的词面相关度：命中的必备技能数组（保序去重由 Set 保证）
function matchedSkillsOf(exp, requiredSkills) {
  const text = `${exp.name}${exp.role}${exp.description}${exp.metrics.join('')}`;
  return requiredSkills.filter((skill) => text.includes(skill));
}

// ---- 第三步：经历定向重写（消费 D3 双向证据，D4 量化证据辅助）----
function buildStep3(d3, d4, parsedJob, parsedResume, candidate, next) {
  const groups = [];
  const relevant = candidate.experiences.filter(
    (exp) => matchedSkillsOf(exp, parsedJob.requiredSkills).length > 0,
  );

  // D3 判定缺失或无任何相关经历：只给风险提示，不硬套关联（单元素单组）
  if (d3.verdict === '缺失' || relevant.length === 0) {
    const hasDeduction = d3.deductions.length > 0;
    groups.push([
      next({
        actionType: RISK,
        suggestion:
          `你的四段经历与该岗位职责词面重合度低（D3 判定「${d3.verdict}」、评分 ${d3.score}）：` +
          `${hasDeduction ? d3.deductions[0] : '无直接对口经历'}。不建议在简历中硬套关联，跨岗投递应先补齐对口项目证据。`,
        basisDimension: 'd3Experience',
        sourceField: hasDeduction ? 'deductions' : 'candidateQuote',
        sourceQuote: hasDeduction ? d3.deductions[0] : d3.candidateQuote,
        scoreLoss: scoreLoss(d3),
      }),
    ]);
    return groups;
  }

  relevant.forEach((exp, expIndex) => {
    const group = [];

    // 要点 1：职责靠拢，引用 D3 的 JD 原文
    group.push(
      next({
        actionType: EXPRESS,
        suggestion:
          `「${exp.name}」职责靠拢：把该段首条要点改写为承接 JD 主职责的表述（见来源引用中的 JD 原文），` +
          '突出你实际承担的环节，不扩大职责边界。',
        basisDimension: 'd3Experience',
        sourceField: 'jdQuote',
        sourceQuote: d3.jdQuote,
        scoreLoss: scoreLoss(d3),
      }),
    );

    // 要点 2：量化结果前置；证据优先取 D4 候选指标，回退 D3 简历引用
    const usesD4 = exp.metrics.includes(d4.candidateQuote);
    group.push(
      next({
        actionType: EXPRESS,
        suggestion:
          `「${exp.name}」量化结果前置：把「${exp.metrics[0]}」提为该段重点要点，用幅度型数字承接 JD 的结果导向要求。`,
        basisDimension: usesD4 ? 'd4Quantitative' : 'd3Experience',
        sourceField: 'candidateQuote',
        sourceQuote: usesD4 ? d4.candidateQuote : d3.candidateQuote,
        scoreLoss: usesD4 ? scoreLoss(d4) : scoreLoss(d3),
      }),
    );

    // 要点 3：动作词对齐（取简历解析器确定性命中的动作词，为空则跳过）
    const parsedExp = parsedResume.experiences.find((item) => item.name === exp.name);
    const actionWords = parsedExp?.actionWords ?? [];
    if (actionWords.length > 0) {
      group.push(
        next({
          actionType: EXPRESS,
          suggestion:
            `「${exp.name}」动作词对齐：以简历已有的「${actionWords.slice(0, 3).join('、')}」等动作词领写要点，` +
            '与 JD 职责动词保持同一口径，避免换成你没做过的表述。',
          basisDimension: 'd3Experience',
          sourceField: 'candidateQuote',
          sourceQuote: d3.candidateQuote,
          scoreLoss: scoreLoss(d3),
        }),
      );
    }

    // 要点 4：D3 扣分项只在第一段相关经历对冲一次，避免重复
    if (expIndex === 0 && d3.deductions.length > 0) {
      group.push(
        next({
          actionType: STRENGTHEN,
          suggestion:
            `岗位级缺口对冲：${d3.deductions[0]} 在各段经历与面试中如实说明经验边界，不用无关经历包装弥补。`,
          basisDimension: 'd3Experience',
          sourceField: 'deductions',
          sourceQuote: d3.deductions[0],
          scoreLoss: scoreLoss(d3),
        }),
      );
    }

    groups.push(group);
  });

  return groups;
}

// ---- 第四步：风险前置应对（消费 D5 风险标签与扣分项）----
function buildStep4(d5, next) {
  const items = [];
  const loss = scoreLoss(d5);

  for (const deduction of d5.deductions) {
    items.push(
      next({
        actionType: RISK,
        suggestion:
          `面试前置应对：针对「${deduction}」，在反问环节主动要求量化口径（频率/比例/考核规则/薪资区间），` +
          '把开放风险变成可核验问题后再决定是否接受。',
        basisDimension: 'd5RiskFit',
        sourceField: 'deductions',
        sourceQuote: deduction,
        scoreLoss: loss,
      }),
    );
  }

  items.push(
    next({
      actionType: EXPRESS,
      suggestion:
        `简历表达：用已有的稳定交付证据承接强度类风险——「${d5.candidateQuote}」，面试时作为抗压与准时交付的事实佐证，而不是空泛表态。`,
      basisDimension: 'd5RiskFit',
      sourceField: 'candidateQuote',
      sourceQuote: d5.candidateQuote,
      scoreLoss: loss,
    }),
  );

  if (d5.deductions.length === 0) {
    items.push(
      next({
        actionType: RISK,
        suggestion:
          'JD 未命中显性风险线索：投递前仍建议通过在职者确认团队节奏与考核口径，面试时主动询问岗位边界与成长路径。',
        basisDimension: 'd5RiskFit',
        sourceField: 'jdQuote',
        sourceQuote: d5.jdQuote,
        scoreLoss: loss,
      }),
    );
  }

  return items;
}

/**
 * 方案规则层主入口：消费 MatchResult 五维证据卡，产出四步确定性方案。
 * 同输入必须 deep equal（由 Vitest 锁死）。
 */
export function buildPlanRuleBase({ job, candidate, parsedJob, parsedResume, matchResult }) {
  const d1 = dimOf(matchResult, 'd1HardGate');
  const d2 = dimOf(matchResult, 'd2Skill');
  const d3 = dimOf(matchResult, 'd3Experience');
  const d4 = dimOf(matchResult, 'd4Quantitative');
  const d5 = dimOf(matchResult, 'd5RiskFit');

  const builders = {
    s1HardGate: () => buildStep1(d1, job, candidate, actionFactory('s1HardGate')),
    s2SkillGap: () => buildStep2(d2, parsedJob, candidate, actionFactory('s2SkillGap')),
    s3ExperienceRewrite: () =>
      buildStep3(d3, d4, parsedJob, parsedResume, candidate, actionFactory('s3ExperienceRewrite')),
    s4RiskFrontload: () => buildStep4(d5, actionFactory('s4RiskFrontload')),
  };

  const steps = PLAN_STEPS.map(({ stepKey, title }) =>
    finalizeStep(stepKey, title, builders[stepKey]()),
  );

  return {
    id: `PLAN-${job.id}`,
    jobId: job.id,
    candidateId: candidate.id,
    engineVersion: PLAN_ENGINE_VERSION,
    steps,
  };
}
