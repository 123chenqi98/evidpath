// S16 ai-job 适配器测试：Vitest node 环境，全部注入假 fetch，零真实网络请求。
import { describe, expect, it, vi } from 'vitest';
import {
  AIJOB_DEGRADE_REASONS,
  REMOTE_JOB_LIMIT,
  buildJdRawText,
  fetchRemoteJobs,
  inferDirection,
  isCampusRecruit,
  mapEducation,
  mapRecruitType,
  normalizeRemoteItem,
  normalizeRemoteItems,
  toRemoteJobId,
} from '../aiJobAdapter.js';

function makeItem(overrides = {}) {
  return {
    record_id: 'rec001',
    company: '测试科技有限公司',
    job_title: '数据分析校招生',
    city: '杭州',
    industry: '互联网',
    recruit_type: '秋招',
    company_nature: '民营企业',
    target: '27届',
    degree: '本科起',
    updated_at: '2026-11-30',
    deadline: '2026/12/31',
    apply_url: 'https://example.com/apply/rec001',
    announcement_url: 'https://example.com/notice/rec001',
    note: '有笔试',
    ...overrides,
  };
}

function fakeFetch(payload, init = {}) {
  return vi.fn(async () => {
    if (init.throwError) throw init.throwError;
    return {
      ok: init.ok ?? true,
      status: init.status ?? 200,
      json: async () => {
        if (init.badJson) throw new SyntaxError('Unexpected token < in JSON');
        return payload;
      },
    };
  });
}

function envelope(items, overrides = {}) {
  return {
    source: '实习面经看板',
    total: items.length,
    has_more: false,
    page_token: null,
    items,
    ...overrides,
  };
}

describe('aiJobAdapter · 纯规范化', () => {
  it('标准 item：id 确定性派生、字段映射正确、派生数组只来自原文、source 标真实岗', () => {
    const item = makeItem();
    const job = normalizeRemoteItem(item);

    expect(job.id).toBe('AJOB-rec001');
    // 确定性：同一 record_id 任意次派生结果一致
    expect(toRemoteJobId(item.record_id)).toBe(job.id);
    expect(job.company).toBe('测试科技有限公司');
    expect(job.title).toBe('数据分析校招生');
    expect(job.city).toBe('杭州');
    expect(job.educationRequired).toBe('本科');
    expect(job.cohortRequired).toBe('27届');
    expect(job.direction).toBe('数据分析');
    expect(job.recruitType).toBe('秋招');
    // 标题/备注未出现技能与职责线索时保持空数组，绝不补造
    expect(job.requiredSkills).toEqual([]);
    expect(job.preferredSkills).toEqual([]);
    expect(job.responsibilitySummary).toEqual([]);
    expect(job.riskClues).toEqual([]);
    // 要求摘要只由结构化字段原值组成
    expect(job.requirementSummary).toEqual(['学历：本科起', '届别：27届', '招聘类型：秋招']);
    expect(job.source).toEqual({ isFictional: false, label: '实习面经看板' });
    expect(job.origin).toMatchObject({
      kind: 'remote',
      sourceLabel: '实习面经看板',
      applyUrl: 'https://example.com/apply/rec001',
      announcementUrl: 'https://example.com/notice/rec001',
      deadline: '2026/12/31',
      industry: '互联网',
      companyNature: '民营企业',
      note: '有笔试',
      updatedAt: '2026-11-30',
    });
  });

  it('备注含技能与职责线索时按关键词派生；截止时间缺失时如实标为风险线索', () => {
    const job = normalizeRemoteItem(
      makeItem({
        deadline: '',
        note: '负责经营日报；熟练 SQL 与 Python；会 Tableau 优先',
      }),
    );
    // 「熟练/优先」区分的技能语境由 jobProfile 统一裁决：非加分语境归必备，加分语境归加分
    expect(job.requiredSkills).toContain('SQL');
    expect(job.requiredSkills).toContain('Python');
    expect(job.preferredSkills).toContain('Tableau');
    expect(job.responsibilitySummary).toEqual(['负责经营日报']);
    expect(job.riskClues).toEqual([
      { keyword: '截止时间', label: '投递截止未注明', evidence: '' },
    ]);
  });

  it('jdRawText 只用远程真实字段拼装，每个纳入片段都能在原 item 回溯', () => {
    const item = makeItem();
    const job = normalizeRemoteItem(item);
    const traceableValues = [
      item.company,
      item.job_title,
      item.industry,
      item.company_nature,
      item.degree,
      item.target,
      item.city,
      item.recruit_type,
      item.note,
    ];
    for (const value of traceableValues) {
      expect(job.jdRawText).toContain(value);
    }
    // 直接对纯函数做同样断言，锁定模板行为
    expect(buildJdRawText(item)).toBe(job.jdRawText);
  });

  it('稀疏 item：缺 city/degree/target/note 不抛错并按口径兜底，缺失片段不进 jdRawText', () => {
    const sparse = makeItem({
      city: '',
      degree: '',
      target: '',
      note: '',
    });
    const job = normalizeRemoteItem(sparse);
    expect(job.city).toBe('未知');
    expect(job.educationRequired).toBe('本科');
    expect(job.cohortRequired).toBe('');
    expect(job.jdRawText).not.toContain('备注');
    expect(job.jdRawText).not.toContain('届别要求');
    // 公司+岗位仍在，jdRawText 不得为空串
    expect(job.jdRawText).toContain(sparse.company);
    expect(job.jdRawText.length).toBeGreaterThan(0);
  });

  it('公司与岗位均缺失的条目返回 null（丢弃，不伪造）', () => {
    expect(normalizeRemoteItem(makeItem({ company: '', job_title: '' }))).toBeNull();
    expect(normalizeRemoteItem(makeItem({ company: '测试公司', job_title: '' }))).toBeNull();
  });

  it('学历/校招类型/方向映射表与兜底口径', () => {
    expect(mapEducation('博士研究生')).toBe('博士');
    expect(mapEducation('硕士及以上')).toBe('硕士');
    expect(mapEducation('研究生')).toBe('硕士');
    expect(mapEducation('大专')).toBe('大专');
    expect(mapEducation('专科起')).toBe('大专');
    expect(mapEducation('本科及以上')).toBe('本科');
    expect(mapEducation('不限')).toBe('本科');
    expect(mapEducation('')).toBe('本科');

    expect(mapRecruitType('提前批')).toBe('提前批');
    expect(mapRecruitType('2027 春招')).toBe('春招');
    expect(mapRecruitType('秋季校招')).toBe('秋招');
    expect(mapRecruitType('')).toBe('秋招');
    expect(mapRecruitType('社会招聘')).toBe('秋招');

    expect(inferDirection('AI 数据分析师')).toBe('AI 数据分析');
    expect(inferDirection('大模型算法工程师')).toBe('AI 数据分析');
    expect(inferDirection('BI 商业分析师')).toBe('BI 分析');
    expect(inferDirection('经营分析岗')).toBe('BI 分析');
    expect(inferDirection('数据研发工程师')).toBe('数据研发');
    expect(inferDirection('数仓开发')).toBe('数据研发');
    expect(inferDirection('人力资源岗')).toBe('数据分析');
  });
});

describe('aiJobAdapter · 校招过滤与截断', () => {
  it('含「实习」的 recruit_type 一律剔除，秋招/春招/提前批保留', () => {
    expect(isCampusRecruit('实习')).toBe(false);
    expect(isCampusRecruit('日常实习')).toBe(false);
    expect(isCampusRecruit('秋招')).toBe(true);
    expect(isCampusRecruit('春招')).toBe(true);
    expect(isCampusRecruit('提前批')).toBe(true);

    const items = [
      makeItem({ record_id: 'rec-intern', recruit_type: '实习' }),
      makeItem({ record_id: 'rec-autumn', recruit_type: '秋招' }),
      makeItem({ record_id: 'rec-spring', recruit_type: '春招' }),
      makeItem({ record_id: 'rec-early', recruit_type: '提前批' }),
    ];
    const { items: normalized, stats } = normalizeRemoteItems(items);
    // 三条 updated_at 相同，按 record_id 字典序稳定兜底
    expect(normalized.map((job) => job.id)).toEqual([
      'AJOB-rec-autumn',
      'AJOB-rec-early',
      'AJOB-rec-spring',
    ]);
    expect(stats.internshipFiltered).toBe(1);
    expect(stats.kept).toBe(3);
  });

  it('超额时按 updated_at 倒序保留最新的 40 条，截断数如实统计', () => {
    const items = Array.from({ length: 45 }, (_unused, index) => {
      const seq = index + 1;
      return makeItem({
        record_id: `rec${String(seq).padStart(3, '0')}`,
        updated_at: `2026-11-${String(seq).padStart(2, '0')}`,
      });
    });
    const { items: normalized, stats } = normalizeRemoteItems(items);
    expect(normalized).toHaveLength(REMOTE_JOB_LIMIT);
    expect(stats.truncated).toBe(5);
    expect(normalized[0].id).toBe('AJOB-rec045');
    expect(normalized[39].id).toBe('AJOB-rec006');
    expect(normalized.some((job) => job.id === 'AJOB-rec001')).toBe(false);
  });

  it('无效条目计入 invalidDropped 且不占用截断名额', () => {
    const items = [
      makeItem({ record_id: 'rec-bad', company: '', job_title: '' }),
      makeItem({ record_id: 'rec-good' }),
    ];
    const { items: normalized, stats } = normalizeRemoteItems(items);
    expect(stats.invalidDropped).toBe(1);
    expect(normalized.map((job) => job.id)).toEqual(['AJOB-rec-good']);
  });
});

describe('aiJobAdapter · fetchRemoteJobs（假 fetch 注入）', () => {
  it('200 成功：规范化条目与分页字段透传，AbortSignal 注入到请求', async () => {
    const payload = envelope([makeItem()], { has_more: true, page_token: 'cGFnZVRva2VuOjIw' });
    const fetchImpl = fakeFetch(payload);
    const result = await fetchRemoteJobs({ fetchImpl, baseUrl: 'https://remote.test/' });

    expect(result.ok).toBe(true);
    expect(result.reason).toBeNull();
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe('AJOB-rec001');
    expect(result.hasMore).toBe(true);
    expect(result.pageToken).toBe('cGFnZVRva2VuOjIw');
    expect(result.sourceLabel).toBe('实习面经看板');

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://remote.test/api/jobs');
    expect(options.method).toBe('GET');
    expect(options.headers).toEqual({ Accept: 'application/json' });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it('外部 AbortSignal 透传：中止后收敛为 unreachable 而非抛错', async () => {
    // 模拟真实 fetch：signal 中止时以 AbortError reject
    const fetchImpl = vi.fn(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );
    const external = new AbortController();
    const pending = fetchRemoteJobs({ fetchImpl, signal: external.signal, timeoutMs: 5000 });
    external.abort();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(AIJOB_DEGRADE_REASONS.unreachable);
  });

  it('非 2xx → aijob_http_error', async () => {
    const fetchImpl = fakeFetch({}, { ok: false, status: 502 });
    const result = await fetchRemoteJobs({ fetchImpl });
    expect(result).toEqual({ ok: false, reason: AIJOB_DEGRADE_REASONS.httpError });
  });

  it('响应体不是合法 JSON → aijob_bad_payload', async () => {
    const fetchImpl = fakeFetch(null, { badJson: true });
    const result = await fetchRemoteJobs({ fetchImpl });
    expect(result).toEqual({ ok: false, reason: AIJOB_DEGRADE_REASONS.badPayload });
  });

  it('信封缺 items 数组 → aijob_bad_payload', async () => {
    const fetchImpl = fakeFetch({ source: '实习面经看板', total: 0 });
    const result = await fetchRemoteJobs({ fetchImpl });
    expect(result).toEqual({ ok: false, reason: AIJOB_DEGRADE_REASONS.badPayload });
  });

  it('网络层 reject → aijob_unreachable', async () => {
    const fetchImpl = fakeFetch(null, { throwError: new TypeError('fetch failed') });
    const result = await fetchRemoteJobs({ fetchImpl });
    expect(result).toEqual({ ok: false, reason: AIJOB_DEGRADE_REASONS.unreachable });
  });

  it('超时 reject → aijob_timeout（timeoutMs 可注入，测试不等待真实 8 秒）', async () => {
    // 模拟真实 fetch：内部 AbortController 超时中止后以 AbortError reject
    const fetchImpl = vi.fn(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => {
            const err = new Error('The operation was timed out');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );
    const result = await fetchRemoteJobs({ fetchImpl, timeoutMs: 20 });
    expect(result).toEqual({ ok: false, reason: AIJOB_DEGRADE_REASONS.timeout });
  });
});
