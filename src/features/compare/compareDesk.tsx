import { useState } from 'react';
import { jobs } from '@/data/seed';
import type { Comparison } from '@/types';
import { fetchComparison } from '@/lib/api';
import { CompareMatrix } from './CompareMatrix';
import { RecommendationCard } from './RecommendationCard';
import { CsvExportButton } from './CsvExportButton';

const COMPARE_MIN = 2;
const COMPARE_MAX = 5;

export function CompareDesk() {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = selected.size;
  const canSubmit = count >= COMPARE_MIN && count <= COMPARE_MAX;

  function toggleJob(jobId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  }

  const hint =
    count === 0
      ? `请勾选至少 ${COMPARE_MIN} 个岗位再发起对比`
      : count < COMPARE_MIN
        ? `再选至少 ${COMPARE_MIN - count} 个岗位（当前 ${count}/${COMPARE_MAX}）`
        : count > COMPARE_MAX
          ? `最多选择 ${COMPARE_MAX} 个岗位，请取消 ${count - COMPARE_MAX} 个（当前 ${count} 个）`
          : `已满足发起条件（${count}/${COMPARE_MAX}），可生成对比`;

  async function handleGenerate() {
    if (!canSubmit || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchComparison([...selected]);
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
          勾选 {COMPARE_MIN}–{COMPARE_MAX} 个岗位并排比较：高信息密度对比矩阵 + 带原文证据的确定性推荐排序，
          可一键导出 CSV。全部演示数据均为虚构。
        </p>
      </div>

      <div className="compare-selector">
        <div className="compare-selector-head">
          <h3>选择对比岗位</h3>
          <span className="compare-count" aria-live="polite">
            已选 <b>{count}</b> / {COMPARE_MAX}（至少 {COMPARE_MIN} 个）
          </span>
        </div>

        <div className="compare-pick-grid" role="group" aria-label="岗位多选（复选框）">
          {jobs.map((job) => {
            const checked = selected.has(job.id);
            return (
              <label
                key={job.id}
                className={checked ? 'compare-pick-card is-checked' : 'compare-pick-card'}
              >
                <input
                  type="checkbox"
                  className="compare-pick-check"
                  checked={checked}
                  onChange={() => toggleJob(job.id)}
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

        <div className="compare-action-row">
          <span className={canSubmit ? 'compare-hint' : 'compare-hint compare-hint-warn'}>{hint}</span>
          <button
            type="button"
            className="cluster-btn cluster-btn-primary"
            disabled={!canSubmit || loading}
            onClick={handleGenerate}
          >
            {loading ? '正在生成对比…' : '生成对比'}
          </button>
        </div>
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
              <div className="degraded-banner" role="status">
                当前为离线分析快照（{comparison.degradeReasons.join('、') || '语义层未连通'}
                ）：对比与排序由确定性规则与预置证据聚合生成
              </div>
            )}
            {comparison.deduped && (
              <div className="compare-dedup-hint" role="status">
                检测到重复岗位，已自动去重后再对比。
              </div>
            )}
            <CompareMatrix comparison={comparison} />
            <RecommendationCard comparison={comparison} />
            <CsvExportButton jobIds={comparison.selectedJobIds} />
            <p className="compare-footnote">对比与排序仅聚合现有匹配引擎产物，不新增模型调用；证据均为 JD / 简历原文子串。</p>
          </>
        )}
      </div>
    </section>
  );
}

export default CompareDesk;
