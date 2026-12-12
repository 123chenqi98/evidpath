// S20 岗位差距分析面板：fetchJobs + fetchMatch 薄编排，报告推导全部委托 resumeGapModel 纯函数。
// 纪律：
// 1. 请求只走 src/lib/api.ts 既有封装，本组件不出现直接 fetch，不新增 LLM 调用、不碰 storage。
// 2. D1 引擎隔离不推翻：选岗器只列 isGapSelectableJob 判定的非远程岗，远程岗不进入 match 引擎。
// 3. 证据只渲染 fetchMatch 信封下发的 jdQuote/candidateQuote/deductions 原文，改进建议只来自模板常量。
import { useEffect, useState } from 'react';
import type { Job, JobCatalogResponse, MatchResponse } from '@/types';
import { fetchJobs, fetchMatch } from '@/lib/api';
import { deriveGapReport, isGapSelectableJob, type GapItem } from './resumeGapModel';

const VERDICT_CLASS: Record<GapItem['verdict'], string> = {
  满足: 'verdict-pass',
  部分满足: 'verdict-partial',
  缺失: 'verdict-miss',
  硬伤: 'verdict-fail',
};

const SEVERITY_LABEL: Record<GapItem['severity'], string> = {
  hard: '硬性缺口',
  weak: '待加强',
  ok: '已达标',
};

export function GapAnalysisPanel() {
  const [catalog, setCatalog] = useState<JobCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [jobId, setJobId] = useState('');

  const [matchData, setMatchData] = useState<MatchResponse | null>(null);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchTick, setMatchTick] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // 岗位目录三态：挂载与手动重载重拉，cancelled-flag 防竞态，失败可重试
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    fetchJobs()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response);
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

  // D1 隔离：选岗器只保留引擎可选岗（远程校招岗被排除），保持目录原顺序
  const selectableJobs: Job[] = (catalog?.items ?? []).filter(isGapSelectableJob);

  // 选定岗位后拉 match：未选岗不请求；切换岗位/手动重试时旧请求以 cancelled flag 丢弃，避免竞态覆盖
  useEffect(() => {
    if (!jobId) {
      setMatchData(null);
      setMatchError(null);
      setMatchLoading(false);
      return;
    }
    let cancelled = false;
    setMatchLoading(true);
    setMatchError(null);
    setExpanded(new Set());
    fetchMatch(jobId)
      .then((response) => {
        if (!cancelled) setMatchData(response);
      })
      .catch((err: unknown) => {
        if (!cancelled) setMatchError(err instanceof Error ? err.message : '差距分析加载失败');
      })
      .finally(() => {
        if (!cancelled) setMatchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, matchTick]);

  function toggle(dimension: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dimension)) next.delete(dimension);
      else next.add(dimension);
      return next;
    });
  }

  const report = matchData ? deriveGapReport(matchData.item) : null;

  return (
    <section className="gap-analysis">
      <div className="job-pool-head">
        <h3>岗位差距分析</h3>
        <p>基于五维匹配结果确定性推导缺口与改进建议，零新增 LLM 调用；远程校招岗不支持引擎差距分析</p>
      </div>

      {catalogLoading && <div className="drawer-status">正在加载可选岗位目录…</div>}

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

      {!catalogLoading && !catalogError && catalog && (
        <>
          {catalog.degraded && (
            <div
              className="degraded-banner"
              role="status"
              data-degrade-code={catalog.degradeReason ?? undefined}
            >
              岗位目录当前为离线快照：未接入外部模型，仅展示已聚合岗位
            </div>
          )}

          <label className="gap-select-field">
            <span className="candidate-editor-label">选择分析岗位（仅引擎可选岗）</span>
            <select
              className="candidate-editor-select"
              value={jobId}
              onChange={(event) => setJobId(event.target.value)}
            >
              <option value="">请选择岗位</option>
              {selectableJobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.company} · {job.title}（{job.city}）
                </option>
              ))}
            </select>
          </label>
          <p className="gap-remote-note">远程校招岗不支持引擎差距分析，已从选岗器中排除。</p>

          {jobId && matchLoading && (
            <div className="drawer-status">正在运行差距分析，请稍候…</div>
          )}

          {jobId && matchError && (
            <div className="catalog-banner catalog-banner-error" role="alert">
              <strong>差距分析加载失败</strong>
              <span>{matchError}</span>
              <button
                type="button"
                className="filter-reset"
                onClick={() => setMatchTick((tick) => tick + 1)}
              >
                重新加载
              </button>
            </div>
          )}

          {jobId && !matchLoading && !matchError && matchData && report && (
            <div className="gap-report">
              {matchData.degraded && (
                <div
                  className="degraded-banner"
                  role="status"
                  data-degrade-code={matchData.degradeReason ?? undefined}
                >
                  当前为离线快照：未接入外部模型，结论由确定性规则与预置证据生成
                </div>
              )}

              <div className="match-summary">
                <div className="match-total">
                  <span className="match-total-num">{report.totalScore}</span>
                  <span className="match-total-label">综合评分 / 100</span>
                </div>
                <div className="match-summary-meta">
                  <span className={`decision-badge decision-${report.decision}`}>
                    {report.decision}
                  </span>
                  <span className="gap-count">
                    差距项 <strong>{report.gapCount}</strong> 个（硬性缺口 / 待加强）
                  </span>
                  {report.strongest && (
                    <span className="gap-strongest">
                      最强维度：{report.strongest.label}（{report.strongest.score} 分）
                    </span>
                  )}
                </div>
              </div>

              {report.gapCount === 0 ? (
                <div className="job-empty" role="status">
                  <p className="job-empty-title">五个维度均已达标，当前无差距项</p>
                  <p className="job-empty-desc">
                    保持现有简历证据，可直接进入投递与面试准备环节。
                  </p>
                </div>
              ) : (
                <div className="evidence-cards">
                  {report.items.map((item) => {
                    const open = expanded.has(item.dimension);
                    return (
                      <article key={item.dimension} className="evidence-card">
                        <button
                          type="button"
                          className="evidence-card-head"
                          aria-expanded={open}
                          // 阻止鼠标点击产生焦点滚动，保证展开/收起 scrollY 零位移（键盘 Tab 焦点不受影响）
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => toggle(item.dimension)}
                        >
                          <span className="evidence-card-title">
                            {item.label}
                            <em className={`gap-severity gap-severity-${item.severity}`}>
                              {SEVERITY_LABEL[item.severity]}
                            </em>
                          </span>
                          <span className="evidence-card-right">
                            <span className={`verdict-pill ${VERDICT_CLASS[item.verdict]}`}>
                              {item.verdict}
                            </span>
                            <span className="evidence-score">{item.score}</span>
                            <span
                              className={`evidence-caret ${open ? 'evidence-caret-open' : ''}`}
                              aria-hidden="true"
                            >
                              ⌄
                            </span>
                          </span>
                        </button>

                        {open && (
                          <div className="evidence-card-body">
                            <p className="gap-suggestion">{item.suggestion}</p>
                            <div className="quote-grid">
                              <div className="quote-block">
                                <h5>JD 原文引用</h5>
                                <p className="quote-text">「{item.jdQuote}」</p>
                              </div>
                              <div className="quote-block">
                                <h5>简历事实引用</h5>
                                <p className="quote-text">「{item.candidateQuote}」</p>
                              </div>
                            </div>
                            {item.deductions.length > 0 && (
                              <div className="deduction-block">
                                <h5>扣分项</h5>
                                <ul className="deduction-list">
                                  {item.deductions.map((line) => (
                                    <li key={line}>{line}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
