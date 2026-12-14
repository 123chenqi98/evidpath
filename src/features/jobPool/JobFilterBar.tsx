import type { JobFilterState } from './filters';
import { buildActiveFilterChips, removeFilterChip } from './jobTableModel';

interface JobFilterBarProps {
  filter: JobFilterState;
  options: {
    cities: string[];
    directions: string[];
    recruitTypes: string[];
    educations: string[];
  };
  resultCount: number;
  totalCount: number;
  onChange: (next: JobFilterState) => void;
  onReset: () => void;
}

export function JobFilterBar({
  filter,
  options,
  resultCount,
  totalCount,
  onChange,
  onReset,
}: JobFilterBarProps) {
  const patch = (key: keyof JobFilterState, value: string) =>
    onChange({ ...filter, [key]: value });
  // S40：已生效条件回显成标签，单个 × 只移除该条件（其余条件原样保留）
  const chips = buildActiveFilterChips(filter);

  return (
    <section className="filter-bar" aria-label="岗位筛选">
      <div className="filter-controls">
        <input
          className="filter-input filter-keyword"
          type="search"
          placeholder="搜索公司 / 岗位 / 技能关键词"
          value={filter.keyword}
          onChange={(e) => patch('keyword', e.target.value)}
          aria-label="关键词筛选"
        />

        <select
          className="filter-select"
          value={filter.city}
          onChange={(e) => patch('city', e.target.value)}
          aria-label="城市筛选"
        >
          <option value="">城市：全部</option>
          {options.cities.map((city) => (
            <option key={city} value={city}>
              城市：{city}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filter.education}
          onChange={(e) => patch('education', e.target.value)}
          aria-label="学历筛选"
        >
          <option value="">学历：全部</option>
          {options.educations.map((level) => (
            <option key={level} value={level}>
              学历：{level}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filter.direction}
          onChange={(e) => patch('direction', e.target.value)}
          aria-label="岗位方向筛选"
        >
          <option value="">方向：全部</option>
          {options.directions.map((direction) => (
            <option key={direction} value={direction}>
              方向：{direction}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filter.recruitType}
          onChange={(e) => patch('recruitType', e.target.value)}
          aria-label="招聘类型筛选"
        >
          <option value="">招聘类型：全部</option>
          {options.recruitTypes.map((type) => (
            <option key={type} value={type}>
              {type === '实习' ? '实习（全部）' : type}
            </option>
          ))}
        </select>

        <button type="button" className="filter-reset" onClick={onReset}>
          清除筛选
        </button>
      </div>

      {/* S40 已选条件回显：标签可单个移除，解决「筛完不知道选了哪些条件」 */}
      {chips.length > 0 && (
        <div className="filter-chip-row" role="group" aria-label="已选筛选条件">
          <span className="filter-chip-row-label">已选条件</span>
          {chips.map((chip) => (
            <span key={chip.key} className="filter-chip">
              <span className="filter-chip-text">
                {chip.label}：{chip.value}
              </span>
              <button
                type="button"
                className="filter-chip-remove"
                onClick={() => onChange(removeFilterChip(filter, chip.key))}
                aria-label={`移除筛选条件 ${chip.label}：${chip.value}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <p className="filter-result-count" aria-live="polite">
        共 {totalCount} 个岗位，当前命中 <strong>{resultCount}</strong> 个
      </p>
    </section>
  );
}
