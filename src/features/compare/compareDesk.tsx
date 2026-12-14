import { useEffect, useMemo, useState } from 'react';
import type { Comparison, Job, JobCatalogResponse } from '@/types';
import { fetchComparison, fetchJobs } from '@/lib/api';
import { CompareMatrix } from './CompareMatrix';
import { RecommendationCard } from './RecommendationCard';
import { CsvExportButton } from './CsvExportButton';
import {
  buildCompareHint,
  canSubmit,
  isEngineEligible,
  partitionJobs,
  toggleSelection,
} from './compareSelection';

const COMPARE_MIN = 2;
const COMPARE_MAX = 5;
const REMOTE_PREVIEW_LIMIT = 18;

// S52：远程岗位 title 是飞书看板原样的多岗串（常见 100+ 字），收起态只取首个岗位名，杜绝整串平铺
function firstPosition(title: string): string {
  const parts = title
    .split(/[、，,；;/／|｜·\n\r]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts[0] ?? title;
}

export function CompareDesk() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // S52：远程岗位区默认收起（纯内存状态，不落 localStorage，刷新后回到收起）
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // S18：聚合岗位目录三态替代静态 seed import；cancelled-flag 范式与 JobPool/集群工作台一致
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    fetchJobs()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response);
        setJobs(response.items);
      })
      .catch((err: unknown) => {
        if (!cancelled) setCatalogError(err instanceof Error ? err.message : '岗位目录加载失败');
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // 引擎可选集合：仅非远程岗（与 S17 D1 隔离口径一致），远程岗可见不可选、永不进入 selected
  const eligibleIds = useMemo(() => {
    const ids = new Set<string>();
    jobs.forEach((job) => {
      if (isEngineEligible(job)) ids.add(job.id);
    });
    return ids;
  }, [jobs]);

  const { eligible: eligibleJobs, remote: remoteJobs } = useMemo(
    () => partitionJobs(jobs, eligibleIds),
    [jobs, eligibleIds],
  );
  const remotePreview = useMemo(() => remoteJobs.slice(0, REMOTE_PREVIEW_LIMIT), [remoteJobs]);

  const count = selected.size;
  const submittable = canSubmit(selected, eligibleIds, COMPARE_MIN, COMPARE_MAX);
  const hint = buildCompareHint(count, COMPARE_MIN, COMPARE_MAX);
  const catalogReady = !catalogLoading && !catalogError;

  function toggleJob(job: Job) {
    setSelected((prev) => toggleSelection(prev, job.id, isEngineEligible(job), COMPARE_MAX));
  }

  async function handleGenerate() {
    if (!submittable || loading) return;
    // 双保险：提交 payload 再按可选集合过滤一次，远程岗（AJOB- 前缀）绝不进入 /api/compare
    const jobIds = [...selected].filter((id) => eligibleIds.has(id));
    if (jobIds.length < COMPARE_MIN || jobIds.length > COMPARE_MAX) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchComparison(jobIds);
      setComparison(res.item);
    } catch (err: unknown) {
      setComparison(null);
      setError(err instanceof Error ? err.message : '生成横向对比失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="compare-desk">
      <div className="compare-head">
        <h2>多岗位横向对比决策台</h2>
        <p>
          勾选 {COMPARE_MIN}–{COMPARE_MAX} 个虚构校招岗并排比较：高信息密度对比矩阵 + 带原文证据的确定性推荐排序，
          可一键导出 CSV。虚构校招岗可运行引擎对比；真实校招和实习记录仅供浏览及外链投递。
        </p>
      </div>

      <div className="compare-selector">
        <div className="compare-selector-head">
          <h3>选择对比岗位</h3>
          <span className="compare-count" aria-live="polite">
            已选 <b>{count}</b> / {COMPARE_MAX}（至少 {COMPARE_MIN} 个）
          </span>
        </div>

        {catalogLoading && (
          <div className="catalog-banner catalog-banner-loading" role="status">
            正在聚合本地虚构快照与远程校招岗位…
          </div>
        )}

        {!catalogLoading && catalogError && (
          <div className="catalog-banner catalog-banner-error" role="alert">
            <strong>岗位目录加载失败</strong>
            <span>{catalogError}</span>
            <button
              type="button"
              className="filter-reset"
              onClick={() => setReloadTick((tick) => tick + 1)}
            >
              重新加载
            </button>
          </div>
        )}

        {catalogReady && catalog?.degraded === true && (
          <div className="catalog-banner catalog-banner-warn" role="status">
            <strong>远程招聘源暂不可用</strong>
            <span>当前展示本地虚构快照岗位，远程服务恢复后将自动重新聚合。</span>
          </div>
        )}

        {catalogReady && (
          <>
            <div className="compare-pick-grid" role="group" aria-label="岗位多选（复选框，仅虚构校招岗）">
              {eligibleJobs.map((job) => {
                const checked = selected.has(job.id);
                const atLimit = count >= COMPARE_MAX;
                return (
                  <label
                    key={job.id}
                    className={checked ? 'compare-pick-card is-checked' : 'compare-pick-card'}
                  >
                    <input
                      type="checkbox"
                      className="compare-pick-check"
                      checked={checked}
                      disabled={atLimit && !checked}
                      onChange={() => toggleJob(job)}
                    />
                    <span className="compare-pick-body">
                      <span className="compare-pick-title">{job.title}</span>
                      <span className="compare-pick-meta">
                        {job.company} · {job.city}
                      </span>
                      <span className="compare-pick-meta">
                        {job.educationRequired} · {job.cohortRequired} · {job.recruitType}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            {remoteJobs.length > 0 && (
              <div className="compare-remote-fold">
                <button
                  type="button"
                  className="compare-remote-fold-head"
                  aria-expanded={remoteOpen}
                  onClick={() => setRemoteOpen((open) => !open)}
                >
                  <span className="compare-remote-fold-text">真实招聘记录 <b>{remoteJobs.length}</b> 条 · 仅外链，不参与引擎对比</span>
                  <span className="compare-remote-fold-action">
                    {remoteOpen ? '收起完整信息 ▴' : '展开完整信息 ▾'}
                  </span>
                </button>

                {remoteJobs.length > REMOTE_PREVIEW_LIMIT && (
                  <p>此处预览 {REMOTE_PREVIEW_LIMIT} 条，<a href="#/jobs">到岗位池筛选全部校招和实习记录</a>。</p>
                )}
                {/* 收起态：每岗一行，只保留公司 + 岗位首项 + 外链 */}
                {!remoteOpen && (
                  <div
                    className="compare-remote-digest"
                    role="group"
                    aria-label="远程校招岗（收起态：公司、岗位首项与官方外链）"
                  >
                    {remotePreview.map((job) => (
                      <div key={job.id} className="compare-remote-row">
                        <span className="compare-remote-row-main">
                          <span className="compare-remote-row-company">{job.company}</span>
                          <span className="compare-remote-row-title">{firstPosition(job.title)}</span>
                        </span>
                        {job.origin?.applyUrl ? (
                          <a
                            className="compare-remote-row-apply"
                            href={job.origin.applyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            官方外链投递
                          </a>
                        ) : (
                          <span className="compare-remote-row-miss">暂无外链</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* 展开态：沿用既有远程卡片布局（隔离徽标 / 完整岗位串 / 官方外链），行为零回退 */}
                {remoteOpen && (
                  <div
                    className="compare-pick-grid"
                    role="group"
                    aria-label="远程校招岗（不可选）"
                  >
                    {remotePreview.map((job) => (
                      <div
                        key={job.id}
                        className="compare-pick-card compare-pick-card-remote"
                        aria-disabled="true"
                      >
                        <span className="compare-pick-body">
                          <span className="compare-pick-origin-badge">
                            {job.origin?.sourceLabel ?? '远程招聘源'}
                          </span>
                          <span className="compare-pick-title">{job.title}</span>
                          <span className="compare-pick-meta">
                            {job.company} · {job.city}
                          </span>
                          <span className="compare-pick-meta">
                            {job.educationRequired} · {job.cohortRequired} · {job.recruitType}
                          </span>
                          <span className="compare-pick-isolate-note">
                            外部招聘记录 · 暂不支持引擎对比
                          </span>
                          {job.origin?.applyUrl && (
                            <a
                              className="compare-pick-apply"
                              href={job.origin.applyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              官方外链投递
                            </a>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="compare-action-row">
              <span className={submittable ? 'compare-hint' : 'compare-hint compare-hint-warn'}>
                {hint}
              </span>
              <button
                type="button"
                className="cluster-btn cluster-btn-primary"
                disabled={!submittable || loading}
                onClick={handleGenerate}
              >
                {loading ? '正在生成对比…' : '生成对比'}
              </button>
            </div>
          </>
        )}
      </div>

      {error && (
        <div className="drawer-status drawer-status-error" role="alert">
          {error}
        </div>
      )}

      <div className="compare-result" aria-busy={loading}>
        {loading && <div className="drawer-status">正在运行横向对比引擎，请稍候…</div>}

        {!loading && comparison && comparison.allFailed && (
          <div className="drawer-status drawer-status-error" role="alert">
            入选岗位的评分引擎全部失败，暂时无法生成对比，请稍后重试。
          </div>
        )}

        {!loading && comparison && !comparison.allFailed && (
          <>
            {comparison.overallDegraded && (
              <div
                className="degraded-banner"
                role="status"
                data-degrade-code={comparison.degradeReasons.join('、') || undefined}
              >
                当前为离线快照：未接入外部模型，对比与排序由确定性规则与预置证据聚合生成
              </div>
            )}
            {comparison.deduped && (
              <div className="compare-dedup-hint" role="status">
                检测到重复岗位，已自动去重后再对比。
              </div>
            )}
            <RecommendationCard comparison={comparison} />
            <CompareMatrix comparison={comparison} />
            <CsvExportButton jobIds={comparison.selectedJobIds} />
            <p className="compare-footnote">
              对比与排序仅聚合现有匹配引擎产物，不新增模型调用；证据均为后端下发的 JD / 简历原文子串；远程校招岗仅展示与外链投递，不进入对比引擎。
            </p>
          </>
        )}
      </div>
    </section>
  );
}

export default CompareDesk;
