import { useEffect, useRef, useState } from 'react';
import type { BattlePack, ClusterTrackOutput } from '@/types';
import {
  ApiError,
  createApplication,
  fetchBattlePack,
  fetchBattlePackMarkdown,
} from '@/lib/api';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';

interface BattlePackPanelProps {
  jobId: string;
}

type JoinState =
  | { kind: 'idle' }
  | { kind: 'joining' }
  | { kind: 'joined'; message: string }
  | { kind: 'error'; message: string };

type CopyState =
  | { kind: 'idle' }
  | { kind: 'copying' }
  | { kind: 'copied'; message: string }
  | { kind: 'error'; message: string };

export function BattlePackPanel({ jobId }: BattlePackPanelProps) {
  const [pack, setPack] = useState<BattlePack | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [preparedDownload, setPreparedDownload] = useState<{ jobId: string; url: string } | null>(null);
  const downloadUrlRef = useRef<string | null>(null);
  const downloadRequestRef = useRef<AbortController | null>(null);
  const [joinState, setJoinState] = useState<JoinState>({ kind: 'idle' });
  const [copyState, setCopyState] = useState<CopyState>({ kind: 'idle' });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDownloadError(null);
    setDownloading(false);
    setPreparedDownload(null);
    setCopyState({ kind: 'idle' });
    fetchBattlePack(jobId)
      .then((res) => {
        if (!cancelled) setPack(res.item);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '备战包加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      downloadRequestRef.current?.abort();
      downloadRequestRef.current = null;
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
      downloadUrlRef.current = null;
    };
  }, [jobId]);

  async function handleBlobDownload() {
    if (downloadRequestRef.current) return;
    const request = new AbortController();
    downloadRequestRef.current = request;
    setDownloading(true);
    setDownloadError(null);
    setPreparedDownload(null);
    if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current);
    downloadUrlRef.current = null;
    try {
      const markdown = await fetchBattlePackMarkdown(jobId, request.signal);
      if (request.signal.aborted) return;
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      downloadUrlRef.current = url;
      setPreparedDownload({ jobId, url });
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `battle-pack-${jobId}.md`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err: unknown) {
      if (!request.signal.aborted) {
        setDownloadError(err instanceof Error ? err.message : 'Markdown 下载失败');
      }
    } finally {
      if (downloadRequestRef.current === request) {
        downloadRequestRef.current = null;
        setDownloading(false);
      }
    }
  }

  /** S53 复制全文：与主入口下载同一份 Markdown 原文，只做剪贴板投递，不落盘不建第二套下载逻辑 */
  async function handleCopyAll() {
    setCopyState({ kind: 'copying' });
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setCopyState({ kind: 'error', message: '当前浏览器不支持自动复制，请改用「下载 Markdown」' });
      return;
    }
    try {
      const markdown = await fetchBattlePackMarkdown(jobId);
      await clipboard.writeText(markdown);
      setCopyState({ kind: 'copied', message: '已复制全部 Markdown' });
    } catch {
      setCopyState({ kind: 'error', message: '复制失败，请改用「下载 Markdown」' });
    }
  }

  async function handleJoinBoard() {
    const track = pack?.stages.find((stage) => stage.stageKey === 'track');
    const recommendation = track ? (track.output as ClusterTrackOutput).recommendation : null;
    const confirmed = window.confirm(
      `确认以「待投递」初始态把岗位 ${jobId} 加入投递追踪？\n（集群只读，建单走既有 POST /api/applications）`,
    );
    if (!confirmed) return;
    setJoinState({ kind: 'joining' });
    try {
      const res = await createApplication(jobId, recommendation?.suggestedNote);
      // S10 引导埋点 s4：备战包建单同为真实建单入口，幂等打勾
      markOnboardingStep('s4_track');
      setJoinState({ kind: 'joined', message: `已建单 ${res.item.id}，当前态：${res.item.status}` });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'duplicate_active_application') {
        setJoinState({ kind: 'error', message: '该岗位已存在非终态投递记录，无需重复建单' });
      } else {
        setJoinState({
          kind: 'error',
          message: err instanceof Error ? err.message : '加入投递追踪失败',
        });
      }
    }
  }

  if (loading) {
    return (
      <section className="battle-pack">
        <div className="drawer-status">正在聚合五阶段产物，生成岗位备战包…</div>
      </section>
    );
  }

  if (error || !pack) {
    return (
      <section className="battle-pack">
        <div className="drawer-status drawer-status-error" role="alert">
          {error ?? '备战包不可用'}
        </div>
      </section>
    );
  }

  return (
    <section className="battle-pack">
      <header className="battle-pack-head">
        <h3>岗位备战包 · {pack.jobTitle}</h3>
        <p>
          引擎 {pack.engineVersion} · 决策 {pack.decision ?? '暂无'} · 总分 {pack.totalScore ?? '暂无'}
          {pack.overallDegraded ? ' · 离线快照（规则生成）' : ''}
        </p>
      </header>

      <ol className="battle-pack-catalog">
        {pack.stages.map((stage, index) => (
          <li key={stage.stageKey} className={`battle-pack-chapter battle-pack-chapter-${stage.status}`}>
            <span className="battle-pack-chapter-order">{index + 1}</span>
            <span className="battle-pack-chapter-role">{stage.role}</span>
            <span className="battle-pack-chapter-status">{stage.status === 'done' ? '已归档' : '失败'}</span>
          </li>
        ))}
      </ol>

      <div className="battle-pack-actions">
        <button type="button" className="cluster-btn cluster-btn-primary" onClick={handleBlobDownload} disabled={downloading}>
          {downloading ? '正在准备下载…' : '下载 Markdown'}
        </button>
        <button
          type="button"
          className="cluster-btn battle-pack-copy-btn"
          onClick={handleCopyAll}
          disabled={copyState.kind === 'copying'}
        >
          {copyState.kind === 'copying' ? '正在复制…' : '复制全文'}
        </button>
        <button
          type="button"
          className="cluster-btn cluster-btn-secondary"
          onClick={handleJoinBoard}
          disabled={joinState.kind === 'joining'}
        >
          {joinState.kind === 'joining' ? '正在建单…' : '加入投递追踪'}
        </button>
      </div>

      {preparedDownload?.jobId === jobId && !downloading && (
        <p className="battle-pack-fallback">
          <span>下载没有反应？</span>
          <a href={preparedDownload.url} download={`battle-pack-${jobId}.md`}>
            手动保存同一份备战包
          </a>
        </p>
      )}

      {copyState.kind === 'copied' && (
        <p className="battle-pack-hint battle-pack-hint-ok" role="status">
          {copyState.message}
        </p>
      )}
      {copyState.kind === 'error' && (
        <p className="battle-pack-hint cluster-agent-error" role="alert">
          {copyState.message}
        </p>
      )}

      {downloadError && (
        <p className="cluster-agent-error" role="alert">
          {downloadError}
        </p>
      )}
      {joinState.kind === 'joined' && (
        <p className="battle-pack-hint battle-pack-hint-ok" role="status">
          {joinState.message}
        </p>
      )}
      {joinState.kind === 'error' && (
        <p className="battle-pack-hint cluster-agent-error" role="alert">
          {joinState.message}
        </p>
      )}
      <p className="battle-pack-footnote">备战包结论由确定性规则层生成；Markdown 内保留 jdQuote / candidateQuote 原文证据引用。</p>
    </section>
  );
}
