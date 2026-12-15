// S7 集群编排器单测：纯函数、幂等、降级、失败收敛、Markdown 确定性。
// 无 LLM 密钥环境下五阶段必须全部 degraded=true 且不抛错。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jobs from '../../../data/jobs.json';
import candidate from '../../../data/candidate.json';
import { parseJobProfile } from '../../parsers/jobParser.js';
import { parseResumeFromJson } from '../../parsers/resumeParser.js';
import { getMatch, _resetForTest as resetMatchCache } from '../../scoring/llmClient.js';
import {
  getPlan,
  getInterview,
  _resetForTest as resetPlanningCache,
} from '../../planning/planningLlmClient.js';
import { isValidStatus } from '../../applications/statusMachine.js';
import { CLUSTER_STAGES, CLUSTER_ENGINE_VERSION } from '../clusterConstants.js';
import {
  buildBattlePack,
  ClusterStageError,
  getBlueprint,
  renderBattlePackMarkdown,
  runStage,
} from '../orchestrator.js';

const job = jobs[0];
const FIXED_NOW = '2026-12-08T00:00:00.000Z';

// 可观测的引擎装配：默认全部复用真实引擎，单测用 vi.fn 验证调用关系
function spyEngines() {
  return {
    parseJobProfile: vi.fn(parseJobProfile),
    parseResumeFromJson: vi.fn(parseResumeFromJson),
    getMatch: vi.fn(getMatch),
    getPlan: vi.fn(getPlan),
    getInterview: vi.fn(getInterview),
  };
}

beforeEach(() => {
  resetMatchCache();
  resetPlanningCache();
  vi.unstubAllEnvs();
});

describe('蓝图（唯一事实来源）', () => {
  it('阶段顺序固定为 screen→diagnose→plan→interview→track，且每阶段 gate=true', () => {
    const blueprint = getBlueprint();
    expect(blueprint.engineVersion).toBe(CLUSTER_ENGINE_VERSION);
    expect(blueprint.stages.map((s) => s.stageKey)).toEqual([
      'screen',
      'diagnose',
      'plan',
      'interview',
      'track',
    ]);
    expect(blueprint.stages.map((s) => s.order)).toEqual([1, 2, 3, 4, 5]);
    expect(blueprint.stages.every((s) => s.gate === true)).toBe(true);
    expect(blueprint.stages.every((s) => typeof s.responsibility === 'string' && s.responsibility.length > 0)).toBe(true);
  });
});

describe('runStage 五阶段分别调用对应引擎且产出 evidenceRefs', () => {
  it('screen：调用两个解析器，输出三项硬门槛核对与双向证据', async () => {
    const engines = spyEngines();
    const stage = await runStage({ job, candidate, stageKey: 'screen', engines });
    expect(stage.status).toBe('done');
    expect(engines.parseJobProfile).toHaveBeenCalledTimes(1);
    expect(engines.parseResumeFromJson).toHaveBeenCalledTimes(1);
    expect(stage.output.checks.map((c) => c.gate)).toEqual(['education', 'cohort', 'city']);
    expect(stage.output.allPassed).toBe(true);
    expect(stage.evidenceRefs).toHaveLength(3);
    expect(stage.evidenceRefs.every((r) => r.jdQuote && r.candidateQuote)).toBe(true);
  });

  it('diagnose：调用 getMatch，output 为 MatchResult，证据按五维汇总', async () => {
    const engines = spyEngines();
    const stage = await runStage({ job, candidate, stageKey: 'diagnose', engines });
    expect(stage.status).toBe('done');
    expect(engines.getMatch).toHaveBeenCalledTimes(1);
    expect(stage.output.jobId).toBe(job.id);
    expect(stage.output.dimensions).toHaveLength(5);
    expect(stage.evidenceRefs).toHaveLength(5);
    expect(stage.evidenceRefs.every((r) => r.locator.startsWith('output.dimensions['))).toBe(true);
  });

  it('plan：调用 getPlan，output 为四步方案，证据引用全部来自引擎 sourceQuote', async () => {
    const engines = spyEngines();
    const stage = await runStage({ job, candidate, stageKey: 'plan', engines });
    expect(stage.status).toBe('done');
    expect(engines.getPlan).toHaveBeenCalledTimes(1);
    expect(stage.output.steps).toHaveLength(4);
    expect(stage.evidenceRefs.length).toBeGreaterThan(0);
    expect(stage.evidenceRefs.every((r) => typeof r.quote === 'string' && r.quote.length > 0)).toBe(true);
  });

  it('interview：调用 getInterview，output 为题单，证据来自 evidenceQuote', async () => {
    const engines = spyEngines();
    const stage = await runStage({ job, candidate, stageKey: 'interview', engines });
    expect(stage.status).toBe('done');
    expect(engines.getInterview).toHaveBeenCalledTimes(1);
    expect(stage.output.groups).toHaveLength(3);
    expect(stage.evidenceRefs.length).toBeGreaterThan(0);
  });

  it('track：不调写接口，建议状态名全部合法，风险提醒只引用引擎产出', async () => {
    const engines = spyEngines();
    const stage = await runStage({ job, candidate, stageKey: 'track', engines });
    expect(stage.status).toBe('done');
    // 引擎装配中不存在任何写接口，结构上保证追踪官只读
    expect(engines).not.toHaveProperty('createApplication');
    const { recommendation } = stage.output;
    expect(isValidStatus(recommendation.suggestedStatus)).toBe(true);
    expect(['待投递', '已投递', '笔试', '面试中', 'Offer', '已拒绝', '已关闭']).toContain(
      recommendation.suggestedStatus,
    );
    expect(typeof recommendation.suggestedNote).toBe('string');
    expect(Array.isArray(recommendation.riskReminders)).toBe(true);
    expect(stage.evidenceRefs.length).toBeGreaterThan(0);
  });
});

describe('非法 stageKey 与未知岗位', () => {
  it('非法 stageKey 抛 unknown_cluster_stage（路由映射 400）', async () => {
    await expect(runStage({ job, candidate, stageKey: 'not-a-stage' })).rejects.toMatchObject({
      name: 'ClusterStageError',
      code: 'unknown_cluster_stage',
    });
    expect(ClusterStageError).toBeDefined();
  });

  it('buildBattlePack 未知 jobId 抛 job_not_found', async () => {
    await expect(
      buildBattlePack({ jobId: 'JOB-404', jobs, candidate, now: () => FIXED_NOW }),
    ).rejects.toMatchObject({ code: 'job_not_found' });
  });
});

describe('buildBattlePack 聚合', () => {
  it('五阶段产物齐全，totalScore/decision 与 diagnose 阶段一致', async () => {
    const pack = await buildBattlePack({ jobId: job.id, jobs, candidate, now: () => FIXED_NOW });
    expect(pack.stages.map((s) => s.stageKey)).toEqual(CLUSTER_STAGES.map((s) => s.stageKey));
    expect(pack.stages.every((s) => s.status === 'done')).toBe(true);
    const diagnose = pack.stages.find((s) => s.stageKey === 'diagnose');
    expect(pack.totalScore).toBe(diagnose.output.totalScore);
    expect(pack.decision).toBe(diagnose.output.decision);
    expect(pack.jobTitle).toBe(job.title);
    expect(pack.candidateName).toBe(candidate.name);
    expect(pack.generatedAt).toBe(FIXED_NOW);
    expect(pack.engineVersion).toBe(CLUSTER_ENGINE_VERSION);
  });
});

describe('renderBattlePackMarkdown 确定性与证据完整性', () => {
  it('包含五个二级标题、评分表、双向原文证据、数据来源页脚，且连渲染两次 deep equal', async () => {
    const pack = await buildBattlePack({ jobId: job.id, jobs, candidate, now: () => FIXED_NOW });
    const markdown = renderBattlePackMarkdown(pack);
    const renderedAgain = renderBattlePackMarkdown(pack);

    const h2Lines = markdown.split('\n').filter((line) => line.startsWith('## '));
    expect(h2Lines).toHaveLength(6);
    for (const role of ['筛选官', '诊断官', '规划官', '面试官', '追踪官']) {
      expect(h2Lines.some((line) => line.includes(role))).toBe(true);
    }

    // 五维评分 Markdown 表格
    expect(markdown).toContain('| 维度 | 权重 | 得分 | 结论 |');
    expect(markdown).toContain('| --- | --- | --- | --- |');

    // 证据章节逐条列出原文：取无换行的 d3 双向引用做子串断言
    const d3 = pack.stages
      .find((s) => s.stageKey === 'diagnose')
      .output.dimensions.find((d) => d.dimension === 'd3Experience');
    expect(markdown).toContain(d3.jdQuote);
    expect(markdown).toContain(d3.candidateQuote);

    // 追踪建议与数据来源页脚
    expect(markdown).toContain('建议初始状态');
    expect(markdown).toContain('岗位信息来自 27届网申汇总表');

    // 确定性：同一 pack 两次渲染逐字符一致
    expect(markdown).toBe(renderedAgain);
  });
});

describe('降级与异常收敛', () => {
  it('无密钥环境：五阶段均 degraded=true、原因 llm_not_configured 且不抛错', async () => {
    expect(process.env.EVIDPATH_LLM_BASE_URL).toBeUndefined();
    expect(process.env.EVIDPATH_LLM_API_KEY).toBeUndefined();
    for (const stageKey of CLUSTER_STAGES.map((s) => s.stageKey)) {
      const stage = await runStage({ job, candidate, stageKey });
      expect(stage.status).toBe('done');
      expect(stage.degraded).toBe(true);
      expect(stage.degradeReason).toBe('llm_not_configured');
    }
  });

  it('底层引擎抛错时该阶段 status=failed 而非向上抛，且可再次调用重跑', async () => {
    const brokenEngines = {
      ...spyEngines(),
      getMatch: vi.fn(async () => {
        throw new Error('llm boom');
      }),
    };
    const failed = await runStage({ job, candidate, stageKey: 'diagnose', engines: brokenEngines });
    expect(failed.status).toBe('failed');
    expect(failed.output).toBeNull();
    expect(failed.error.code).toBe('stage_engine_error');

    // 重跑（换回真实引擎）成功，证明幂等可恢复
    const retried = await runStage({ job, candidate, stageKey: 'diagnose' });
    expect(retried.status).toBe('done');
    expect(retried.output.dimensions).toHaveLength(5);
  });

  it('筛选官解析器异常同样收敛为 failed，不抛 500', async () => {
    const brokenEngines = {
      ...spyEngines(),
      parseJobProfile: vi.fn(() => {
        throw new Error('parser boom');
      }),
    };
    const failed = await runStage({ job, candidate, stageKey: 'screen', engines: brokenEngines });
    expect(failed.status).toBe('failed');
    expect(failed.error.message).toBe('parser boom');
  });
});

describe('幂等性', () => {
  it('同一 stageKey 连跑两次结果 deep equal', async () => {
    for (const stageKey of CLUSTER_STAGES.map((s) => s.stageKey)) {
      const first = await runStage({ job, candidate, stageKey });
      const second = await runStage({ job, candidate, stageKey });
      expect(second).toEqual(first);
    }
  });
});
