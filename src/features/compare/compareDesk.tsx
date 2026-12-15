/**
 * S58 多岗位横向对比决策台：任选 2–5 个真实岗位并排对照。
 *
 * 口径：
 * - 无档案：只渲染前端本地投影的基础字段矩阵，不调用 /api/compare（实测 400 profile_required），
 *   不显示空矩阵或假分数；提供去简历页的 CTA。
 * - 有档案：自动调用 /api/compare 补齐匹配分、硬门槛结论与决策档位；接口失败只提示错误，保留基础矩阵。
 * - CSV 与页面矩阵同源，无档案也可导出。
 */
import { useEffect, useMemo, useState } from 'react';
import type { Comparison, Job, JobCatalogResponse } from '@/types';
import { ApiError, fetchComparison, fetchJobs } from '@/lib/api';
import { buildJobRow } from '@/features/jobPool/jobTableModel';
import { JobPicker } from '@/components/jobPicker/JobPicker';
import { goToResume, readDecisionProfileReady } from '@/components/jobPicker/decisionContext';
import { formatJobTitleSummary } from '@/components/jobPicker/jobPickerModel';
import { CompareMatrix } from './CompareMatrix';
import { RecommendationCard } from './RecommendationCard';
import { CsvExportButton } from './CsvExportButton';
import {
  COMPARE_MAX,
  COMPARE_MIN,
  buildCompareHint,
  canCompare,
  dedupeCompareIds,
  removeCompareJob,
} from './compareSelection';
import { buildCompareCsv, buildCompareMatrixModel } from './compareMatrixModel';

export function CompareDesk() {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [profileReady, setProfileReady] = useState(() => readDecisionProfileReady());
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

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

  const selectedRows = useMemo(() => {
    const byId = new Map(jobs.map((job) => [job.id, job]));
    return selectedIds
      .map((id) => byId.get(id))
      .filter((job): job is Job => job !== undefined)
      .map((job) => buildJobRow(job));
  }, [jobs, selectedIds]);

  const selectionKey = selectedIds.join('|');

  // 档案就绪且已选 2–5 个岗位时自动补匹配分；换选、减选立即收敛旧结论，避免展示过期排名
  useEffect(() => {
    const ids = selectionKey ? selectionKey.split('|') : [];
    if (!profileReady || !canCompare(ids, COMPARE_MIN, COMPARE_MAX)) {
      setComparison(null);
      setCompareLoading(false);
      setCompareError(null);
      return undefined;
    }
    let cancelled = false;
    setComparison(null);
    setCompareLoading(true);
    setCompareError(null);
    fetchComparison(ids)
      .then((res) => {
        if (!cancelled) setComparison(res.item);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setComparison(null);
        // 以服务端口径为准：本地档案判定与请求档案不一致时回落基础矩阵
        if (err instanceof ApiError && err.code === 'profile_required') {
          setProfileReady(false);
          return;
        }
        setCompareError(err instanceof Error ? err.message : '匹配分计算失败');
      })
      .finally(() => {
        if (!cancelled) setCompareLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectionKey, profileReady]);

  const matrix = useMemo(
    () =>
      buildCompareMatrixModel(selectedRows, comparison, {
        includeMatch: profileReady,
        loading: compareLoading,
      }),
    [selectedRows, comparison, profileReady, compareLoading],
  );
  const csv = useMemo(() => buildCompareCsv(matrix), [matrix]);

  const count = selectedIds.length;
  const hint = buildCompareHint(count, COMPARE_MIN, COMPARE_MAX);

  const profileHint = !profileReady
    ? '未检测到已保存的简历档案：当前矩阵只展示可核验字段，完善档案后可看到匹配分与门槛结论。'
    : compareLoading
      ? '正在按已保存档案计算匹配分与硬门槛结论…'
      : compareError
        ? compareError
        : comparison?.allFailed
          ? '入选岗位的评分引擎全部失败：基础字段仍可核对，请稍后重试。'
          : '匹配分与硬门槛结论已按当前档案计算完成，可导出 CSV。';

  function handleConfirm(ids: string[]) {
    // 双保险：确认结果去重并截断到上限，选择器与页面都不产生第 6 个岗位
    setSelectedIds(dedupeCompareIds(ids).slice(0, COMPARE_MAX));
  }

  function handleRemove(jobId: string) {
    setSelectedIds((prev) => removeCompareJob(prev, jobId));
  }

  const pickerTrigger = (
    <JobPicker
      mode="multi"
      jobs={jobs}
      selectedIds={selectedIds}
      onConfirm={handleConfirm}
      triggerLabel="添加岗位"
      triggerClassName="cluster-btn cluster-btn-primary"
      ariaLabel="添加对比岗位"
      dialogTitle="选择要对比的岗位"
      max={COMPARE_MAX}
      disabled={catalogLoading || jobs.length === 0}
    />
  );

  return (
    <section className="compare-desk">
      <header className="decision-head">
        <div className="decision-head-copy">
          <h2>多岗位横向对比决策台</h2>
          <p>
            任选 2–5 个真实岗位并排对照：先看可核验字段，有档案再补匹配分与硬门槛结论，一键导出 CSV。
          </p>
        </div>
        <div className="decision-head-actions">{pickerTrigger}</div>
      </header>

      {catalogLoading && (
        <div className="catalog-banner catalog-banner-loading" role="status">
          正在加载岗位目录快照…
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

      {!catalogLoading && !catalogError && catalog?.degraded === true && (
        <div className="catalog-banner catalog-banner-warn" role="status">
          <strong>招聘快照暂不可用</strong>
          <span>当前展示上次成功读取的岗位快照，恢复后将自动重新加载。</span>
        </div>
      )}

      <div className="compare-chip-bar" aria-label="已选对比岗位">
        <div className="compare-chip-row">
          {selectedRows.length === 0 ? (
            <span className="compare-chip-empty">尚未选择岗位</span>
          ) : (
            selectedRows.map((row) => (
              <span className="compare-chip" key={row.id}>
                <span className="compare-chip-main">{row.company}</span>
                <span className="compare-chip-meta">
                  {formatJobTitleSummary(row.titleHeadline, row.titleCount)} · {row.city}
                </span>
                <button
                  type="button"
                  className="compare-chip-x"
                  aria-label={`移除 ${row.company} ${formatJobTitleSummary(row.titleHeadline, row.titleCount)}`}
                  onClick={() => handleRemove(row.id)}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <div className="compare-chip-actions">
          <span className="compare-count" aria-live="polite">
            已选 <b>{count}</b> / {COMPARE_MAX}（至少 {COMPARE_MIN} 个）
          </span>
          <button
            type="button"
            className="compare-chip-clear"
            disabled={count === 0}
            onClick={() => setSelectedIds([])}
          >
            清空
          </button>
        </div>
      </div>

      {!profileReady && (
        <div className="compare-profile-hint" role="status">
          <div className="compare-profile-copy">
            <strong>完善档案后可看到匹配分与门槛结论</strong>
            <p>
              当前矩阵只展示岗位快照里可核验的字段：公司、城市、学历、届别、类型、行业、企业性质、截止与官方外链。
            </p>
          </div>
          <button type="button" className="cluster-btn cluster-btn-primary" onClick={goToResume}>
            去完善简历档案
          </button>
        </div>
      )}

      {selectedRows.length < COMPARE_MIN ? (
        <div className="decision-empty">
          <h3>{count === 0 ? '先添加岗位，再横向对比' : '再添加 1 个岗位即可生成对比矩阵'}</h3>
          <p>{hint}。</p>
          <p className="decision-empty-note">
            点击右上角「添加岗位」，从 {catalog?.count?.toLocaleString('zh-CN') ?? jobs.length.toLocaleString('zh-CN')}{' '}
            条岗位中搜索并选择；矩阵会并排列出公司、城市、学历门槛、届别、招聘类型、行业、企业性质、截止时间与官方外链
            {profileReady ? '，并自动补齐匹配分与硬门槛结论。' : '；完善档案后还能看到匹配分与门槛结论。'}
          </p>
        </div>
      ) : (
        <div className="compare-result" aria-busy={compareLoading}>
          <CompareMatrix model={matrix} loading={compareLoading} />

          {compareError && (
            <div className="drawer-status drawer-status-error" role="alert">
              {compareError}
            </div>
          )}

          {profileReady && comparison?.allFailed && (
            <div className="drawer-status drawer-status-error" role="alert">
              入选岗位的评分引擎全部失败：基础字段仍可核对，请稍后重试补齐匹配分。
            </div>
          )}

          {profileReady && comparison && !comparison.allFailed && (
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
              <RecommendationCard comparison={comparison} />
            </>
          )}

          <div className="compare-action-row">
            <span className={profileReady ? 'compare-hint' : 'compare-hint compare-hint-warn'}>
              {profileHint}
            </span>
            <CsvExportButton csv={csv} />
          </div>
        </div>
      )}

      <p className="decision-footnote">
        数据口径：基础字段来自岗位快照原文；匹配分与硬门槛结论仅在已保存求职档案时由对比引擎补齐，CSV 与页面矩阵字段一致。
      </p>
    </section>
  );
}

export default CompareDesk;
