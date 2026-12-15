import { SearchableMultiSelect } from '@/components/SearchableMultiSelect';
import { HOT_CITY_OPTIONS } from './cityPickerModel';
import { SORT_OPTIONS } from './jobSort';
import {
  buildPoolFilterChips,
  removePoolCondition,
  type PoolFilterOptions,
  type PoolFilterState,
} from './jobPoolFilter';

interface JobFilterBarProps {
  filter: PoolFilterState;
  options: PoolFilterOptions;
  resultCount: number;
  onChange: (next: PoolFilterState) => void;
  onReset: () => void;
}

interface SelectOption {
  value: string;
  label: string;
}

function SelectField({
  value,
  onChange,
  ariaLabel,
  allLabel,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  allLabel: string;
  options: SelectOption[] | string[];
}) {
  const normalized: SelectOption[] = options.map((option) =>
    typeof option === 'string' ? { value: option, label: option } : option,
  );
  return (
    <select
      className="filter-select s57-filter-select"
      value={value}
      aria-label={ariaLabel}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{allLabel}</option>
      {normalized.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const COHORT_OPTIONS: SelectOption[] = [
  { value: '2027', label: '27 届' },
  { value: 'unlimited', label: '不限' },
  { value: 'other', label: '其他届别' },
];

export function JobFilterBar({ filter, options, resultCount, onChange, onReset }: JobFilterBarProps) {
  const chips = buildPoolFilterChips(filter);
  const update = <K extends keyof PoolFilterState>(key: K, value: PoolFilterState[K]) => {
    onChange({ ...filter, [key]: value });
  };

  return (
    <div className="filter-bar s57-filter-bar">
      <div className="filter-controls s57-filter-grid">
        <input
          type="search"
          className="filter-input filter-keyword"
          placeholder="关键词：公司 / 岗位 / 技能"
          aria-label="关键词（公司、岗位、技能）"
          value={filter.keyword}
          onChange={(event) => update('keyword', event.target.value)}
        />

        <SearchableMultiSelect
          options={options.cities}
          selected={filter.cities}
          onChange={(cities) => update('cities', cities)}
          hotOptions={HOT_CITY_OPTIONS}
          ariaLabel="城市（可多选，最多 5 个）"
          searchPlaceholder="搜索城市，如 杭州"
          emptyText="未找到城市"
        />

        <SelectField
          value={filter.education}
          onChange={(value) => update('education', value as PoolFilterState['education'])}
          ariaLabel="学历要求"
          allLabel="学历：全部"
          options={[...options.educations, '未注明']}
        />

        <SelectField
          value={filter.recruitType}
          onChange={(value) => update('recruitType', value)}
          ariaLabel="招聘类型"
          allLabel="招聘类型：全部"
          options={options.recruitTypes}
        />

        <SelectField
          value={filter.direction}
          onChange={(value) => update('direction', value)}
          ariaLabel="岗位方向"
          allLabel="方向：全部"
          options={options.directions}
        />

        {/* 行业原子选项达数百个，改用可搜索选择器（单选桥接 industry 字符串模型），
            避免出现 100 项以上的原生 select；筛选/芯片/迁移口径不变。 */}
        <SearchableMultiSelect
          options={options.industries}
          selected={filter.industry ? [filter.industry] : []}
          onChange={(next) => update('industry', next[0] ?? '')}
          max={1}
          ariaLabel="行业（可搜索）"
          searchPlaceholder="搜索行业，如 互联网 / 制造"
          emptyText="未找到匹配行业"
        />

        <SelectField
          value={filter.companyNature}
          onChange={(value) => update('companyNature', value)}
          ariaLabel="企业性质"
          allLabel="企业性质：全部"
          options={options.companyNatures}
        />

        <SelectField
          value={filter.cohort}
          onChange={(value) => update('cohort', value as PoolFilterState['cohort'])}
          ariaLabel="届别"
          allLabel="届别：全部"
          options={COHORT_OPTIONS}
        />

        <SelectField
          value={filter.sort}
          onChange={(value) => update('sort', value as PoolFilterState['sort'])}
          ariaLabel="排序方式"
          allLabel="排序：最新更新"
          options={SORT_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
        />

        <label className="s57-check-field">
          <input
            type="checkbox"
            checked={filter.hasApplyUrl}
            onChange={(event) => update('hasApplyUrl', event.target.checked)}
          />
          <span>仅有投递外链</span>
        </label>

        <button type="button" className="filter-reset" onClick={onReset}>
          清除筛选
        </button>
      </div>

      {chips.length > 0 && (
        <div className="filter-chips" role="group" aria-label="已生效筛选条件">
          {chips.map((chip) => (
            <span className="filter-chip" key={chip.id}>
              <span className="filter-chip-label">
                {chip.dimension}：{chip.label}
              </span>
              <button
                type="button"
                className="filter-chip-remove"
                aria-label={`移除${chip.dimension}条件 ${chip.label}`}
                onClick={() => onChange(removePoolCondition(filter, chip.id))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <p className="filter-result-count" aria-live="polite">
        当前命中 <strong>{resultCount.toLocaleString('zh-CN')}</strong> 条真实招聘记录
      </p>
    </div>
  );
}
