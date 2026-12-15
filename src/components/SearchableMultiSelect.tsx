/**
 * S57 通用可搜索多选选择器（受控组件）。
 *
 * - 输入即时过滤、多选（默认上限 5）、热门快捷项、已选项单个移除；
 * - 键盘可达：触发键 ↑/↓ 展开，搜索框 ↑/↓ 移动高亮，Enter 选择，Esc 关闭；
 * - 面板绝对定位不占文档流，打开不造成布局塌陷/滚动跳动；
 * - ≤640px 由全局 CSS 改为贴底全宽抽屉（配合 .s57-ms-scrim）。
 *
 * 纯过滤/切换/键盘索引逻辑在 features/jobPool/cityPickerModel.ts，可独立单测。
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CITY_SELECT_MAX,
  filterPickerOptions,
  moveHighlightIndex,
  toggleCitySelection,
} from '../features/jobPool/cityPickerModel';

export interface SearchableMultiSelectProps {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  /** 热门快捷项（会与真实 options 求交后展示）。 */
  hotOptions?: readonly string[];
  max?: number;
  ariaLabel: string;
  searchPlaceholder?: string;
  emptyText?: string;
  id?: string;
}

export function SearchableMultiSelect({
  options,
  selected,
  onChange,
  hotOptions,
  max = CITY_SELECT_MAX,
  ariaLabel,
  searchPlaceholder = '输入关键字搜索',
  emptyText = '未找到匹配项',
  id,
}: SearchableMultiSelectProps) {
  const reactId = useId();
  const rootId = id ?? `s57-ms-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const listboxId = `${rootId}-listbox`;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [limitHit, setLimitHit] = useState(false);

  const normalizedSelected = useMemo(
    () => selected.filter((item, index) => typeof item === 'string' && selected.indexOf(item) === index),
    [selected],
  );
  const filtered = useMemo(() => filterPickerOptions(options, query), [options, query]);
  const hot = useMemo(() => {
    if (!hotOptions) return [];
    const available = new Set(options);
    return hotOptions.filter((city) => available.has(city));
  }, [hotOptions, options]);

  // 点击组件外部关闭面板。
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  // 打开时把焦点放进搜索框，便于直接输入；关闭时复位高亮与提示。
  // focus 必须带 preventScroll：否则浏览器会把搜索框滚进视口，连带窗口 scrollY 跳动。
  useEffect(() => {
    if (open) {
      setActiveIndex(-1);
      const timer = window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 0);
      return () => window.clearTimeout(timer);
    }
    setQuery('');
    setActiveIndex(-1);
    setLimitHit(false);
    return undefined;
  }, [open]);

  // 高亮项变化时只滚动列表面板自身（手动改 listbox.scrollTop），
  // 绝不调用 scrollIntoView，避免带动窗口 scrollY 跳动。
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const listbox = listboxRef.current;
    const option = optionRefs.current[activeIndex];
    if (!listbox || !option) return;
    const boxRect = listbox.getBoundingClientRect();
    const optionRect = option.getBoundingClientRect();
    if (optionRect.top < boxRect.top) {
      listbox.scrollTop -= boxRect.top - optionRect.top;
    } else if (optionRect.bottom > boxRect.bottom) {
      listbox.scrollTop += optionRect.bottom - boxRect.bottom;
    }
  }, [activeIndex, open]);

  const commitToggle = (city: string) => {
    const result = toggleCitySelection(normalizedSelected, city, max);
    if (result.limitReached) {
      setLimitHit(true);
      return;
    }
    setLimitHit(false);
    onChange(result.next);
  };

  const removeSelected = (city: string) => {
    onChange(normalizedSelected.filter((item) => item !== city));
  };

  const openPanel = () => setOpen(true);
  const closePanel = () => setOpen(false);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => moveHighlightIndex(index, 1, filtered.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => moveHighlightIndex(index, -1, filtered.length));
    } else if (event.key === 'Enter') {
      if (activeIndex >= 0 && filtered[activeIndex]) {
        event.preventDefault();
        commitToggle(filtered[activeIndex]);
      } else if (filtered.length === 1) {
        event.preventDefault();
        commitToggle(filtered[0]);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closePanel();
    }
  };

  const triggerLabel = normalizedSelected.length === 0
    ? ariaLabel
    : `已选 ${normalizedSelected.length}/${max}：${normalizedSelected.join('、')}`;

  return (
    <div className="s57-ms" ref={rootRef} id={rootId}>
      <button
        type="button"
        className="s57-ms-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        title={triggerLabel}
        onClick={() => (open ? closePanel() : openPanel())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={normalizedSelected.length === 0 ? 's57-ms-placeholder' : 's57-ms-summary'}>
          {normalizedSelected.length === 0 ? ariaLabel : `已选 ${normalizedSelected.length} 项`}
        </span>
        <span className="s57-ms-chevron" aria-hidden="true">▾</span>
      </button>

      {open && <div className="s57-ms-scrim" onClick={closePanel} aria-hidden="true" />}

      {open && (
        <div className="s57-ms-panel" role="dialog" aria-label={`${ariaLabel}面板`}>
          <div className="s57-ms-search-row">
            <input
              ref={searchRef}
              type="text"
              className="s57-ms-search"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={`搜索${ariaLabel}`}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(-1);
              }}
              onKeyDown={handleSearchKeyDown}
            />
            <button type="button" className="s57-ms-close" onClick={closePanel} aria-label="关闭选择面板">
              完成
            </button>
          </div>

          {normalizedSelected.length > 0 && (
            <div className="s57-ms-selected" aria-label="已选条件">
              {normalizedSelected.map((city) => (
                <span className="s57-ms-chip" key={city}>
                  <span className="s57-ms-chip-label">{city}</span>
                  <button
                    type="button"
                    className="s57-ms-chip-x"
                    aria-label={`移除${city}`}
                    onClick={() => removeSelected(city)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {hot.length > 0 && (
            <div className="s57-ms-hot" aria-label="热门选项">
              {hot.map((city) => {
                const active = normalizedSelected.includes(city);
                const disabled = !active && normalizedSelected.length >= max;
                return (
                  <button
                    type="button"
                    key={city}
                    className={`s57-ms-hot-chip${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => commitToggle(city)}
                  >
                    {city}
                  </button>
                );
              })}
            </div>
          )}

          <div
            ref={listboxRef}
            className="s57-ms-listbox"
            id={listboxId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={ariaLabel}
          >
            {filtered.length === 0 ? (
              <p className="s57-ms-empty">{emptyText}</p>
            ) : (
              filtered.map((option, index) => {
                const selectedOption = normalizedSelected.includes(option);
                const disabled = !selectedOption && normalizedSelected.length >= max;
                return (
                  <button
                    type="button"
                    key={option}
                    ref={(node) => {
                      optionRefs.current[index] = node;
                    }}
                    role="option"
                    aria-selected={selectedOption}
                    disabled={disabled}
                    className={`s57-ms-option${selectedOption ? ' is-selected' : ''}${
                      index === activeIndex ? ' is-active' : ''
                    }`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => commitToggle(option)}
                  >
                    <span className="s57-ms-option-label">{option}</span>
                    <span className="s57-ms-option-mark" aria-hidden="true">
                      {selectedOption ? '✓' : ''}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="s57-ms-foot" aria-live="polite">
            {limitHit || (max > 1 && normalizedSelected.length >= max)
              ? `最多选择 ${max} 项，请先移除部分选项`
              : `已选 ${normalizedSelected.length}/${max} 项`}
          </div>
        </div>
      )}
    </div>
  );
}
