// 循岗 EvidPath · S4 方案/题单离线 fixture 生成器
// 规则：方案与题单均由确定性规则层真实产出（LLM 仅在线润色措辞），
// 生成时对证据溯源、题量口径与种子事实无矛盾做硬校验，任一不过即抛错失败。
// 用法：npm run gen:planning-fixtures
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jobs from '../data/jobs.json' with { type: 'json' };
import candidate from '../data/candidate.json' with { type: 'json' };
import { parseJobProfile } from '../server/parsers/jobParser.js';
import { parseResumeFromJson } from '../server/parsers/resumeParser.js';
import { buildCandidateCorpus } from '../server/scoring/ruleEngine.js';
import { loadFixture } from '../server/scoring/llmClient.js';
import { PLAN_ACTION_TYPES, PLAN_STEPS, INTERVIEW_GROUPS } from '../server/planning/planningConstants.js';
import { buildPlanRuleBase } from '../server/planning/planEngine.js';
import { buildInterviewRuleBase } from '../server/planning/interviewEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = path.resolve(__dirname, '../server/planning/fixtures');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validatePlan(plan, matchResult, jobId) {
  assert(plan.id === `PLAN-${jobId}`, `[${jobId}] plan.id 不合规`);
  assert(plan.jobId === jobId, `[${jobId}] plan.jobId 不合规`);
  assert(plan.candidateId === candidate.id, `[${jobId}] plan.candidateId 不合规`);
  assert(plan.steps.length === 4, `[${jobId}] 方案必须恰好 4 步`);
  assert(
    plan.steps.map((s) => s.stepKey).join(',') === PLAN_STEPS.map((s) => s.stepKey).join(','),
    `[${jobId}] 步骤键顺序不合规`,
  );

  const dimMap = new Map(matchResult.dimensions.map((d) => [d.dimension, d]));
  const validTypes = Object.values(PLAN_ACTION_TYPES);

  for (const step of plan.steps) {
    assert(step.items.length > 0, `[${jobId}] ${step.stepKey} 不允许空步骤`);
    step.items.forEach((item, index) => {
      assert(validTypes.includes(item.actionType), `[${jobId}] 非法动作类型 ${item.actionType}`);
      assert(item.priority === index + 1, `[${jobId}] ${step.stepKey} 优先级不连续`);

      const dim = dimMap.get(item.basisDimension);
      assert(dim, `[${jobId}] 依据维度 ${item.basisDimension} 不存在`);
      if (item.sourceField === 'jdQuote') {
        assert(item.sourceQuote === dim.jdQuote, `[${jobId}] sourceQuote 不是维度 jdQuote 原值`);
      } else if (item.sourceField === 'candidateQuote') {
        assert(
          item.sourceQuote === dim.candidateQuote,
          `[${jobId}] sourceQuote 不是维度 candidateQuote 原值`,
        );
      } else {
        assert(
          dim.deductions.includes(item.sourceQuote),
          `[${jobId}] sourceQuote 不在维度 deductions 中`,
        );
      }
    });
  }
}

function validateInterview(interview, parsedJob, candidateCorpus, jobId) {
  assert(interview.id === `INTERVIEW-${jobId}`, `[${jobId}] interview.id 不合规`);
  assert(interview.groups.length === 3, `[${jobId}] 题单必须恰好 3 组`);
  assert(
    interview.groups.map((g) => g.groupType).join(',') ===
      INTERVIEW_GROUPS.map((g) => g.groupType).join(','),
    `[${jobId}] 题组顺序不合规`,
  );

  const jdGroup = interview.groups.find((g) => g.groupType === 'jd职责');
  const expGroup = interview.groups.find((g) => g.groupType === '经历深挖');
  const riskGroup = interview.groups.find((g) => g.groupType === '风险压力');
  assert(jdGroup.questions.length >= 3, `[${jobId}] JD 职责题不足 3 道`);
  assert(expGroup.questions.length >= 3, `[${jobId}] 经历深挖题不足 3 道`);
  assert(riskGroup.questions.length >= 1 && riskGroup.questions.length <= 3, `[${jobId}] 风险压力题题量越界`);

  // 候选人不具备的 JD 必备技能：应答要点中禁止出现（防虚构）
  const missingSkills = parsedJob.requiredSkills.filter((s) => !candidate.skills.includes(s));

  for (const group of interview.groups) {
    for (const question of group.questions) {
      assert(question.questionType === group.groupType, `[${jobId}] 题型与题组不一致`);
      assert(question.stem.length > 0 && question.intent.length > 0, `[${jobId}] 题干或考察意图为空`);
      assert(question.answerPoints.length >= 2, `[${jobId}] 应答要点少于 2 条`);
      const inJd = jobs.find((j) => j.id === jobId).jdRawText.includes(question.evidenceQuote);
      const inCorpus = candidateCorpus.includes(question.evidenceQuote);
      assert(inJd || inCorpus, `[${jobId}] evidenceQuote 不是 JD/语料真实子串：${question.questionId}`);
      for (const point of question.answerPoints) {
        for (const skill of missingSkills) {
          assert(!point.includes(skill), `[${jobId}] 应答要点出现候选人不具备的技能「${skill}」`);
        }
      }
    }
  }
}

fs.mkdirSync(FIXTURE_DIR, { recursive: true });

for (const job of jobs) {
  const parsedJob = parseJobProfile(job);
  const parsedResume = parseResumeFromJson(candidate);
  const candidateCorpus = buildCandidateCorpus(candidate);
  // 方案消费与线上降级完全一致的 MATCH fixture，保证证据链同源
  const matchResult = loadFixture(job.id);

  const plan = { ...buildPlanRuleBase({ job, candidate, parsedJob, parsedResume, matchResult }), degraded: true };
  const interview = { ...buildInterviewRuleBase({ job, candidate, parsedJob }), degraded: true };

  validatePlan(plan, matchResult, job.id);
  validateInterview(interview, parsedJob, candidateCorpus, job.id);

  const planPath = path.join(FIXTURE_DIR, `PLAN-${job.id}.json`);
  const interviewPath = path.join(FIXTURE_DIR, `INTERVIEW-${job.id}.json`);
  fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`);
  fs.writeFileSync(interviewPath, `${JSON.stringify(interview, null, 2)}\n`);

  const actionCount = plan.steps.reduce((sum, step) => sum + step.items.length, 0);
  const questionCount = interview.groups.reduce((sum, group) => sum + group.questions.length, 0);
  console.log(
    `[gen:planning] ${job.id} 方案 ${plan.steps.length} 步/${actionCount} 动作，题单 ${questionCount} 题 → ` +
      `${path.relative(process.cwd(), planPath)} / ${path.relative(process.cwd(), interviewPath)}`,
  );
}
