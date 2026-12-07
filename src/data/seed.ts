// 只读 JSON 种子的类型化加载入口（前端侧）
import jobsJson from '@data/jobs.json';
import candidateJson from '@data/candidate.json';
import type { Candidate, Job } from '@/types';

export const jobs: Job[] = jobsJson as Job[];
export const candidate: Candidate = candidateJson as Candidate;
