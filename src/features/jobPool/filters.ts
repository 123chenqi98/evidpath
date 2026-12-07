// 岗位池五维筛选：纯函数，前端本地完成，不请求后端
import type { EducationLevel, Job } from '@/types';

export interface JobFilterState {
  keyword: string;
  city: string; // '' 表示全部
  education: string; // '' 表示全部
  direction: string; // '' 表示全部
  recruitType: string; // '' 表示全部
}

export const EMPTY_FILTER: JobFilterState = {
  keyword: '',
  city: '',
  education: '',
  direction: '',
  recruitType: '',
};

export const EDUCATION_ORDER: EducationLevel[] = ['大专', '本科', '硕士', '博士'];

export function filterJobs(jobs: Job[], filter: JobFilterState): Job[] {
  const keyword = filter.keyword.trim().toLowerCase();
  return jobs.filter((job) => {
    if (filter.city && job.city !== filter.city) return false;
    if (filter.education && job.educationRequired !== filter.education) return false;
    if (filter.direction && job.direction !== filter.direction) return false;
    if (filter.recruitType && job.recruitType !== filter.recruitType) return false;
    if (keyword) {
      const haystack = [
        job.company,
        job.title,
        job.direction,
        ...job.requiredSkills,
        ...job.preferredSkills,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(keyword)) return false;
    }
    return true;
  });
}

/** 从种子中提取筛选项（去重，保持稳定顺序） */
export function buildFilterOptions(jobs: Job[]) {
  const cities = [...new Set(jobs.map((j) => j.city))];
  const directions = [...new Set(jobs.map((j) => j.direction))];
  const recruitTypes = [...new Set(jobs.map((j) => j.recruitType))];
  const educations = EDUCATION_ORDER.filter((level) =>
    jobs.some((j) => j.educationRequired === level),
  );
  return { cities, directions, recruitTypes, educations };
}
