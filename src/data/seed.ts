// 只读 JSON 夹具的类型化加载入口（前端侧）
// S56 起运行时岗位目录只来自服务端快照；这里的本地 JSON 仅作为助手意图路由的测试夹具，
// 已从 data/ 迁到 fixtures/，不再进入任何接口响应。
import jobsJson from '../../fixtures/jobs.json';
import candidateJson from '../../fixtures/candidate.json';
import type { Candidate, Job } from '@/types';

export const jobs: Job[] = jobsJson as Job[];
export const candidate: Candidate = candidateJson as Candidate;
