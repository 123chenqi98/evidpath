/**
 * S58 决策模块通用岗位选择器（集群单选 / 对比多选共用）。
 *
 * - 触发按钮 + 弹层：桌面居中对话框，≤960px 贴底全屏（全局 CSS 负责）；
 * - 关键词防抖 150ms（≤200ms 约束），城市/学历/招聘类型/方向四个快筛；
 * - 结果每页 50 条，绝不一次渲染上万节点；
 * - 最近选择（内存最多 5 个）与收藏岗位快捷入口，均不落任何本地存储；
 * - 键盘 ↑↓ 移动、Enter 确认、Esc 关闭，关闭后焦点回到触发按钮；
 * - 弹层为 fixed 覆盖层，开合不改变页面 scrollY，焦点一律 preventScroll。
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import type { Job } from '@/types';
import { buildJobRow } from '@/features/jobPool/jobTableModel';
import { moveHighlightIndex } from '@/features/jobPool/cityPickerModel';
import {
  EMPTY_PICKER_FILTER,
  PICKER_PAGE_SIZE,
  PICKER_SELECTION_MAX,
  buildPickerOptions,
  filterPickerJobs,
  formatJobTitleSummary,
  formatPickerJobSummary,
  paginatePickerJobs,
  togglePickerDraft,
  type JobPickerFilter,
} from './jobPickerModel';
import {
  readFavoriteJobIds,
  readRecentJobIds,
  rememberPickedJobs,
  toggleFavoriteJobId,
} from './jobPickerSession';

/** 关键词防抖窗口：150ms，满足任务书 ≤200ms 约束 */
const KEYWORD_DEBOUNCE_MS = 150;

export interface JobPickerProps {
  /** 聚合岗位目录（真实岗位 + 夹具岗位同权） */
  jobs: Job[];
  mode: 'single' | 'multi';
  selectedIds: readonly string[];
  onConfirm: (ids: string[]) => void;
  triggerLabel: ReactNode;
  triggerTitle?: string;
  triggerClassName?: string;
  ariaLabel: string;
  dialogTitle?: string;
  max?: number;
  disabled?: boolean;
}

export function JobPicker({
  jobs,
  mode,
  selectedIds,
  onConfirm,
  triggerLabel,
  triggerTitle,
  triggerClassName = 'cluster-btn cluster-btn-secondary',
  ariaLabel,
  dialogTitle,
  max,
  disabled = false,
}: JobPickerProps) {
  const dialogId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLDivElement | null>>([]);

  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [filter, setFilter] = useState<JobPickerFilter>({ ...EMPTY_PICKER_FILTER });
  const [page, setPage] = useState(1);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [draft, setDraft] = useState<string[]>([]);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  const effectiveMax = mode === 'multi' ? (max ?? PICKER_SELECTION_MAX) : 1;

  const options = useMemo(() => buildPickerOptions(jobs), [jobs]);
  const jobById = useMemo(() => {
    const map = new Map<string, Job>();
    jobs.forEach((job) => map.set(job.id, job));
    return map;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const base = filterPickerJobs(jobs, { ...filter, keyword: debouncedKeyword });
    if (!favoritesOnly) return base;
    const favoriteSet = new Set(favoriteIds);
    return base.filter((job) => favoriteSet.has(job.id));
  }, [jobs, filter, debouncedKeyword, favoritesOnly, favoriteIds]);

  const pageData = useMemo(
    () => paginatePickerJobs(filteredJobs, page, PICKER_PAGE_SIZE),
    [filteredJobs, page],
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const recentJobs = useMemo(
    () => recentIds.map((id) => jobById.get(id)).filter((job): job is Job => job !== undefined),
    [recentIds, jobById],
  );

  // 关键词防抖：输入即时回显，过滤结果延迟 150ms 计算
  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => setDebouncedKeyword(keyword), KEYWORD_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [keyword, open]);

  // 打开后把焦点放进搜索框；preventScroll 保证弹层开合不改变页面 scrollY
  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  // 高亮项变化只滚动列表自身，绝不调用 scrollIntoView
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const list = listRef.current;
    const option = optionRefs.current[activeIndex];
    if (!list || !option) return;
    const box = list.getBoundingClientRect();
    const rect = option.getBoundingClientRect();
    if (rect.top < box.top) {
      list.scrollTop -= box.top - rect.top;
    } else if (rect.bottom > box.bottom) {
      list.scrollTop += rect.bottom - box.bottom;
    }
  }, [activeIndex, open]);

  function openPicker() {
    if (disabled) return;
    setKeyword('');
    setDebouncedKeyword('');
    setFilter({ ...EMPTY_PICKER_FILTER });
    setPage(1);
    setActiveIndex(-1);
    setFavoritesOnly(false);
    setDraft(mode === 'multi' ? [...selectedIds].slice(0, effectiveMax) : []);
    setFavoriteIds(readFavoriteJobIds());
    setRecentIds(readRecentJobIds());
    setOpen(true);
  }

  function closePicker() {
    setOpen(false);
    const trigger = triggerRef.current;
    window.setTimeout(() => trigger?.focus({ preventScroll: true }), 0);
  }

  function commit(ids: string[]) {
    const unique = ids.filter((id, index) => ids.indexOf(id) === index).slice(0, effectiveMax);
    if (unique.length === 0) return;
    onConfirm(unique);
    setRecentIds(rememberPickedJobs(unique));
    closePicker();
  }

  function activateJob(job: Job) {
    if (mode === 'single') {
      commit([job.id]);
      return;
    }
    setDraft((prev) => togglePickerDraft(prev, job.id, effectiveMax));
    // 多选后把焦点留在搜索框，键盘用户可继续 ↑↓ / Enter，不会掉回页面正文
    searchRef.current?.focus({ preventScroll: true });
  }

  function updateFilter(key: keyof JobPickerFilter, value: string) {
    setFilter((prev) => ({ ...prev, [key]: value }) as JobPickerFilter);
    setPage(1);
    setActiveIndex(-1);
  }

  function goPage(next: number) {
    setPage(next);
    setActiveIndex(-1);
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => moveHighlightIndex(index, delta, pageData.items.length));
      return;
    }
    if (event.key === 'Enter') {
      // 未手动高亮时 Enter 直接确认首条结果：打开 → 输入 → Enter 三步完成选岗
      const job = activeIndex >= 0 ? pageData.items[activeIndex] : pageData.items[0];
      if (job) {
        event.preventDefault();
        activateJob(job);
      }
    }
  }

  function handlePanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closePicker();
    }
  }

  function handleToggleFavorite(event: ReactMouseEvent<HTMLButtonElement>, jobId: string) {
    event.stopPropagation();
    setFavoriteIds(toggleFavoriteJobId(jobId));
  }

  function handleRecent(job: Job) {
    if (mode === 'single') {
      commit([job.id]);
      return;
    }
    setDraft((prev) => togglePickerDraft(prev, job.id, effectiveMax));
  }

  const selectedSet = useMemo(
    () => new Set(mode === 'multi' ? draft : selectedIds),
    [mode, draft, selectedIds],
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel}
        title={triggerTitle}
        disabled={disabled}
        onClick={openPicker}
      >
        {triggerLabel}
      </button>

      {open && (
        <div
          className="job-picker-overlay"
          onClick={(event) => {
            if (event.target === event.currentTarget) closePicker();
          }}
        >
          <div
            className="job-picker-panel"
            id={dialogId}
            role="dialog"
            aria-modal="true"
            aria-label={dialogTitle ?? ariaLabel}
            onKeyDown={handlePanelKeyDown}
          >
            <div className="job-picker-head">
              <div className="job-picker-head-copy">
                <h3 className="job-picker-title">{dialogTitle ?? ariaLabel}</h3>
                <p className="job-picker-subtitle">
                  {mode === 'multi'
                    ? `最多选择 ${effectiveMax} 个岗位并排对比；已选岗位会随矩阵实时更新`
                    : '输入关键词后点击结果，或按 Enter 直接选定岗位'}
                </p>
              </div>
              <button type="button" className="job-picker-close" aria-label="关闭岗位选择器" onClick={closePicker}>
                ×
              </button>
            </div>

            <div className="job-picker-search-row">
              <input
                ref={searchRef}
                type="search"
                className="job-picker-search"
                value={keyword}
                placeholder="搜索公司或岗位，如 字节 / 数据分析"
                aria-label="搜索公司或岗位"
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setPage(1);
                  setActiveIndex(-1);
                }}
                onKeyDown={handleSearchKeyDown}
              />
            </div>

            <div className="job-picker-filters">
              <select
                className="job-picker-select"
                value={filter.city}
                aria-label="城市快筛"
                onChange={(event) => updateFilter('city', event.target.value)}
              >
                <option value="">城市：全部</option>
                {options.cities.map((city) => (
                  <option key={city} value={city}>
                    {city}
                  </option>
                ))}
              </select>
              <select
                className="job-picker-select"
                value={filter.education}
                aria-label="学历快筛"
                onChange={(event) => updateFilter('education', event.target.value)}
              >
                <option value="">学历：全部</option>
                {options.educations.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
                <option value="未注明">未注明</option>
              </select>
              <select
                className="job-picker-select"
                value={filter.recruitType}
                aria-label="招聘类型快筛"
                onChange={(event) => updateFilter('recruitType', event.target.value)}
              >
                <option value="">类型：全部</option>
                {options.recruitTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <select
                className="job-picker-select"
                value={filter.direction}
                aria-label="方向快筛"
                onChange={(event) => updateFilter('direction', event.target.value)}
              >
                <option value="">方向：全部</option>
                {options.directions.map((direction) => (
                  <option key={direction} value={direction}>
                    {direction}
                  </option>
                ))}
              </select>
            </div>

            <div className="job-picker-quick">
              <button
                type="button"
                className={favoritesOnly ? 'job-picker-fav-toggle is-on' : 'job-picker-fav-toggle'}
                aria-pressed={favoritesOnly}
                onClick={() => {
                  setFavoritesOnly((prev) => !prev);
                  setPage(1);
                  setActiveIndex(-1);
                }}
              >
                仅看收藏（{favoriteIds.length}）
              </button>
              {recentJobs.length > 0 && (
                <div className="job-picker-recent" aria-label="最近选择">
                  <span className="job-picker-quick-label">最近选择</span>
                  {recentJobs.map((job) => (
                    <button
                      type="button"
                      key={job.id}
                      className="job-picker-chip"
                      title={job.title}
                      onClick={() => handleRecent(job)}
                    >
                      {formatPickerJobSummary(job)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              ref={listRef}
              className="job-picker-list"
              role="listbox"
              aria-label="岗位搜索结果"
              aria-multiselectable={mode === 'multi'}
            >
              {pageData.items.length === 0 ? (
                <p className="job-picker-empty">
                  {favoritesOnly
                    ? '收藏夹还没有岗位：点击行尾 ☆ 收藏后可从「仅看收藏」快速选择。'
                    : '未找到匹配岗位：试试更短的关键词，或放宽城市 / 学历 / 类型 / 方向快筛。'}
                </p>
              ) : (
                pageData.items.map((job, index) => {
                  const row = buildJobRow(job);
                  const selected = selectedSet.has(job.id);
                  const active = index === activeIndex;
                  const favorite = favoriteSet.has(job.id);
                  return (
                    <div
                      key={job.id}
                      ref={(node) => {
                        optionRefs.current[index] = node;
                      }}
                      role="option"
                      aria-selected={selected}
                      className={`job-picker-row${selected ? ' is-selected' : ''}${
                        active ? ' is-active' : ''
                      }`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => activateJob(job)}
                    >
                      <span className="job-picker-row-mark" aria-hidden="true">
                        {selected ? '✓' : ''}
                      </span>
                      <span className="job-picker-row-body">
                        <span className="job-picker-row-company">{row.company}</span>
                        <span className="job-picker-row-title">
                          {formatJobTitleSummary(row.titleHeadline, row.titleCount)}
                        </span>
                        <span className="job-picker-row-meta">
                          {row.city} · {row.education} · {row.recruitType}
                          {row.deadlineStatus === 'closed' ? ' · 已截止' : ''}
                        </span>
                      </span>
                      {row.applyUrl && <span className="job-picker-row-link">官方外链</span>}
                      <button
                        type="button"
                        className={
                          favorite ? 'job-picker-row-fav is-favorite' : 'job-picker-row-fav'
                        }
                        aria-label={favorite ? `取消收藏 ${row.company}` : `收藏 ${row.company}`}
                        aria-pressed={favorite}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => handleToggleFavorite(event, job.id)}
                      >
                        {favorite ? '★' : '☆'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="job-picker-foot">
              <div className="job-picker-pager">
                <button
                  type="button"
                  className="job-picker-page-btn"
                  disabled={pageData.page <= 1}
                  onClick={() => goPage(pageData.page - 1)}
                >
                  上一页
                </button>
                <span className="job-picker-page-info">
                  第 {pageData.page} / {pageData.totalPages} 页 · 共 {pageData.total} 条
                </span>
                <button
                  type="button"
                  className="job-picker-page-btn"
                  disabled={pageData.page >= pageData.totalPages}
                  onClick={() => goPage(pageData.page + 1)}
                >
                  下一页
                </button>
              </div>

              {mode === 'multi' ? (
                <div className="job-picker-foot-actions">
                  <span className="job-picker-count">
                    已选 {draft.length}/{effectiveMax}
                    {draft.length >= effectiveMax ? ' · 已达上限' : ''}
                  </span>
                  <button
                    type="button"
                    className="cluster-btn cluster-btn-primary"
                    disabled={draft.length === 0}
                    onClick={() => commit(draft)}
                  >
                    确认选择（{draft.length}）
                  </button>
                </div>
              ) : (
                <span className="job-picker-hint">↑↓ 选择 · Enter 确认 · Esc 关闭</span>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default JobPicker;
