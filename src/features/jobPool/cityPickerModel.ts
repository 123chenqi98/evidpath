/**
 * S57 城市多选选择器纯函数模型。
 * 不依赖 fetch / window / document / React，可直接在 node 测试中运行。
 */

/** 热门城市快捷项（均为真实出现过的原子城市，渲染前会与实际选项求交）。 */
export const HOT_CITY_OPTIONS: readonly string[] = [
  '北京',
  '上海',
  '深圳',
  '杭州',
  '广州',
  '成都',
  '南京',
  '武汉',
];

/** 城市最多可选数量，防止多选条件把结果过滤为空。 */
export const CITY_SELECT_MAX = 5;

/** 搜索框即时过滤：大小写/空白不敏感的包含匹配；空查询返回全量副本。 */
export function filterPickerOptions(
  options: readonly string[],
  query: string,
): string[] {
  const list = Array.isArray(options) ? options : [];
  const keyword = (typeof query === 'string' ? query : '').trim().toLowerCase();
  if (!keyword) return [...list];
  return list.filter(
    (option) => typeof option === 'string' && option.toLowerCase().includes(keyword),
  );
}

/** 只保留真实选项中存在的热门城市，避免渲染出无数据入口。 */
export function buildHotCityChips(options: readonly string[]): string[] {
  const available = new Set((Array.isArray(options) ? options : []).filter(Boolean));
  return HOT_CITY_OPTIONS.filter((city) => available.has(city));
}

export interface CityToggleResult {
  next: string[];
  /** 本次操作是否新增了一个城市（取消选择时为 false）。 */
  added: boolean;
  /** 因达到上限而被拒绝。 */
  limitReached: boolean;
}

/** 切换一个城市的选中态；达到上限时拒绝新增且不改变原数组。 */
export function toggleCitySelection(
  selected: readonly string[],
  city: string,
  max: number = CITY_SELECT_MAX,
): CityToggleResult {
  const current = Array.isArray(selected) ? [...selected] : [];
  if (typeof city !== 'string' || city.trim() === '') {
    return { next: current, added: false, limitReached: false };
  }
  if (current.includes(city)) {
    return { next: current.filter((item) => item !== city), added: false, limitReached: false };
  }
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : CITY_SELECT_MAX;
  if (current.length >= cap) {
    return { next: current, added: false, limitReached: true };
  }
  return { next: [...current, city], added: true, limitReached: false };
}

/** 已选城市规范化：去空、去重、截断到上限。 */
export function normalizeSelectedCities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const city = item.trim();
    if (!city || seen.has(city)) continue;
    seen.add(city);
    result.push(city);
    if (result.length >= CITY_SELECT_MAX) break;
  }
  return result;
}

/**
 * 键盘高亮索引循环移动。
 * index 为 -1（尚无高亮）时，delta=1 落到 0，delta=-1 落到末尾。
 */
export function moveHighlightIndex(index: number, delta: number, count: number): number {
  const total = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (total === 0) return -1;
  // -1 表示尚无高亮：向下落到首项，向上落到末项。
  if (!Number.isFinite(index) || index < 0) return delta >= 0 ? 0 : total - 1;
  const current = Math.floor(index);
  return (((current + delta) % total) + total) % total;
}
