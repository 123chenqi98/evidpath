// S2 解析层接口封装：只对接本机同源 /api，无任何外部服务
import type {
  InterviewResponse,
  MatchResponse,
  ParsedJobProfile,
  ParsedResume,
  PlanResponse,
} from '@/types';

async function readError(res: Response): Promise<never> {
  let message = `请求失败（${res.status}）`;
  try {
    const body = await res.json();
    if (body?.message) message = body.message;
    else if (body?.error) message = body.error;
  } catch {
    // 非 JSON 错误体时保留默认文案
  }
  throw new Error(message);
}

/** JD 确定性解析结果 */
export async function fetchParsedJob(jobId: string): Promise<ParsedJobProfile> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/parsed`);
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedJobProfile;
}

/** 简历 JSON 入口：使用样例李明档案 */
export async function parseResumeFromSeed(): Promise<ParsedResume> {
  const res = await fetch('/api/resume/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'seed' }),
  });
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedResume;
}

/** 简历 PDF 入口：本地 pdfjs 提取，失败时后端返回明确错误码 */
export async function parseResumeFromPdf(file: File): Promise<ParsedResume> {
  const res = await fetch('/api/resume/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  });
  if (!res.ok) return readError(res);
  const body = await res.json();
  return body.item as ParsedResume;
}

/** S3 混合评分：规则层永远在线，LLM 不可用时后端自动回落离线快照 */
export async function fetchMatch(jobId: string, candidateId?: string): Promise<MatchResponse> {
  const res = await fetch(`/api/match/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidateId ? { candidateId } : {}),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as MatchResponse;
}

/** S4 四步定向简历方案：证据链回溯 MatchResult，LLM 仅润色措辞，失败回落离线快照 */
export async function fetchPlan(jobId: string, candidateId?: string): Promise<PlanResponse> {
  const res = await fetch(`/api/plan/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidateId ? { candidateId } : {}),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as PlanResponse;
}

/** S4 文字版面试题单：仅文字题与应答要点，不含语音/ASR/TTS，失败回落离线快照 */
export async function fetchInterview(jobId: string, candidateId?: string): Promise<InterviewResponse> {
  const res = await fetch(`/api/interview/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(candidateId ? { candidateId } : {}),
  });
  if (!res.ok) return readError(res);
  return (await res.json()) as InterviewResponse;
}
