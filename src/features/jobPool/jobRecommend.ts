/**
 * S57 首屏通用推荐纯函数模型。
 *
 * 口径只依赖岗位客观字段（更新时间 / 学历 / 城市 / 招聘类型），
 * 不接收档案方向参数，因此对任意 direction 分布都应得到相同结果。
 */
import type { Job } from '@/types';
import { splitCities } from './filters';
import { sortJobs } from './jobSort';
import { getEducationRank } from './jobSort';
import { splitJobTitleItems } from '../cluster/clusterConstants';

export const RECOMMEND_LIMIT = 6;

/** 热门城市轨道固定四个城市，与任务书口径一致。 */
export const HOT_RECOMMEND_CITIES: readonly string[] = ['北京', '上海', '深圳', '杭州'];

export interface RecommendCardModel {
  id: string;
  company: string;
  /** 首个职位名（长串标题压缩后的首项）。 */
  headline: string;
  /** 标题拆分出的职位名总数，用于「等 N 项」。 */
  titleCount: number;
  city: string;
  education: string;
  /** 截止时间原文；缺失统一显「未注明」。 */
  deadline: string;
  applyUrl: string | null;
}

export function buildRecommendCard(job: Job): RecommendCardModel {
  const items = splitJobTitleItems(job.title);
  const headline = items[0] ?? job.title ?? '';
  const deadlineRaw = typeof job.origin?.deadline === 'string' ? job.origin.deadline.trim() : '';
  const applyUrl = typeof job.origin?.applyUrl === 'string' && job.origin.applyUrl.trim()
    ? job.origin.applyUrl.trim()
    : null;
  return {
    id: job.id,
    company: job.company,
    headline,
    titleCount: items.length,
    city: job.city,
    education: job.educationRequired || '未注明',
    deadline: deadlineRaw || '未注明',
    applyUrl,
  };
}

export interface HotCityLane {
  city: string;
  cards: RecommendCardModel[];
}

export interface RecommendationModel {
  /** 最新更新：按 origin.updatedAt 倒序。 */
  latest: RecommendCardModel[];
  /** 本科可投：大专 / 本科。 */
  bachelor: RecommendCardModel[];
  /** 北上深杭各一组；某城市无数据时整组不出现在数组中。 */
  hotCityLanes: HotCityLane[];
  /** 实习岗位（recruitType 含「实习」）。 */
  internship: RecommendCardModel[];
}

function toCards(jobs: readonly Job[], limit: number): RecommendCardModel[] {
  return jobs.slice(0, limit).map(buildRecommendCard);
}

/** 构建四组通用推荐；任何一组无数据都返回空数组，由 UI 决定整组隐藏。 */
export function buildGeneralRecommendations(
  jobs: readonly Job[],
  limit: number = RECOMMEND_LIMIT,
): RecommendationModel {
  const list = Array.isArray(jobs) ? jobs : [];
  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : RECOMMEND_LIMIT;
  const latestOrdered = sortJobs(list, 'latest');

  const latest = toCards(latestOrdered, safeLimit);

  const bachelorJobs = latestOrdered.filter((job) => {
    const rank = getEducationRank(job.educationRequired);
    return rank >= 0 && rank <= 1;
  });
  const bachelor = toCards(bachelorJobs, safeLimit);

  const internshipJobs = latestOrdered.filter((job) => job.recruitType.includes('实习'));
  const internship = toCards(internshipJobs, safeLimit);

  const hotCityLanes = HOT_RECOMMEND_CITIES.map((city) => {
    const cityJobs = latestOrdered.filter((job) => splitCities(job.city).includes(city));
    return { city, cards: toCards(cityJobs, safeLimit) };
  }).filter((lane) => lane.cards.length > 0);

  return { latest, bachelor, hotCityLanes, internship };
}
