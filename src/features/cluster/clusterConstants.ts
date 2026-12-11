// S47 决策集群岗位选择器的选项文本压缩：纯函数，无 IO / 无时钟 / 不碰 DOM，组件与测试共用同一份规则。
// 背景：远程岗位的 title 常是「技术管理,经营管理,工程管理,职能管理,贸易方向」这类岗位串，
// 最长可到 199 字符，直接塞进原生下拉无法阅读；这里压缩成「公司 · 岗位首项 等 N 项」，
// 完整信息仍由 title 属性与选择后的展示区承载，提交给引擎的 jobId 一律不受影响。
import type { Job } from '@/types';

/** 原生下拉内可见文本上限：超过即折叠，保证窄屏也能辨识（验收口径 ≤40 字符） */
export const CLUSTER_OPTION_LABEL_MAX = 40;

/** 岗位串分隔符：远程数据只用逗号/顿号/分号分隔，不切斜杠以免误伤「AI/数据」这类词 */
const TITLE_ITEM_SEPARATOR = /[,，、;；]+/;

export interface ClusterJobOption {
  /** 与下拉 value 一致的岗位 id，压缩只影响展示文本 */
  jobId: string;
  /** 下拉内可见的压缩文本 */
  label: string;
  /** 完整信息：岗位全称 · 公司（id）· 来源，放在 option/select 的 title 属性与选择后展示区 */
  fullText: string;
}

/** 岗位串拆项：去空白、丢空项，保持原始顺序；空标题返回空数组 */
export function splitJobTitleItems(title: string): string[] {
  if (typeof title !== 'string') return [];
  return title
    .split(TITLE_ITEM_SEPARATOR)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/** 按字符数硬折叠，超出以省略号收尾；保证输出长度不超过 max */
export function clipClusterLabel(text: string, max: number = CLUSTER_OPTION_LABEL_MAX): string {
  const value = typeof text === 'string' ? text.trim() : '';
  if (max <= 0) return '';
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

/** 压缩文本：「公司 · 岗位首项 等 N 项」；单项岗位不带「等 N 项」后缀 */
export function formatClusterJobLabel(job: Job): string {
  const company = typeof job?.company === 'string' ? job.company.trim() : '';
  const items = splitJobTitleItems(job?.title ?? '');
  const headline = items[0] ?? '';
  const suffix = items.length > 1 ? ` 等 ${items.length} 项` : '';
  const headlinePart = headline ? `${headline}${suffix}` : '';
  // 公司或岗位任一缺失时不留「· 」空挂，但可辨识信息一项都不丢
  const base = company && headlinePart ? `${company} · ${headlinePart}` : company || headlinePart;
  return base || '未命名岗位';
}

/** 完整文本：与 S47 之前的选项文本完全一致，确保信息零丢失 */
export function formatClusterJobFullText(job: Job): string {
  const isRemote = job?.origin?.kind === 'remote';
  const title = typeof job?.title === 'string' ? job.title.trim() : '';
  const company = typeof job?.company === 'string' ? job.company.trim() : '';
  const source = isRemote && job.origin?.sourceLabel ? ` · ${job.origin.sourceLabel}` : '';
  return `${title} · ${company}（${job.id}）${source}`;
}

/**
 * 目录 → 选项列表。同一公司同一首个岗位项可能撞成相同文本（如一家公司两条同类岗位），
 * 撞车时追加出现序号区分，避免用户在下拉里看到两个一模一样的选项。
 */
export function buildClusterJobOptions(jobs: Job[]): ClusterJobOption[] {
  const list = Array.isArray(jobs) ? jobs : [];
  const seen = new Map<string, number>();
  return list.map((job) => {
    const base = formatClusterJobLabel(job);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    const marker = occurrence > 1 ? `（${occurrence}）` : '';
    return {
      jobId: job.id,
      label: `${clipClusterLabel(base, CLUSTER_OPTION_LABEL_MAX - marker.length)}${marker}`,
      fullText: formatClusterJobFullText(job),
    };
  });
}
