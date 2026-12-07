import type { JobFilterState } from './filters';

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
          aria-label="校招类型筛选"
        >
          <option value="">校招：全部</option>
          {options.recruitTypes.map((type) => (
            <option key={type} value={type}>
              校招：{type}
            </option>
          ))}
        </select>

        <button type="button" className="filter-reset" onClick={onReset}>
          清除筛选
        </button>
      </div>

      <p className="filter-result-count" aria-live="polite">
        共 {totalCount} 个岗位，当前命中 <strong>{resultCount}</strong> 个
      </p>
    </section>
  );
}
