import { useEffect, useState } from 'react';
import type { ApplicationView } from '@/types';
import { ApiError, createApplication, fetchApplications } from '@/lib/api';
import { isTerminal } from './transitions';
import { markOnboardingStep } from '@/features/onboarding/onboardingStore';
import { openAuthOverlay, useAuthSnapshot } from '@/features/auth/authStore';
import { needsLoginGate } from '@/features/auth/authModel';

interface JoinApplicationButtonProps {
  jobId: string;
}

type JoinState =
  | { kind: 'loading' }
  | { kind: 'absent' }
  | { kind: 'active'; status: string }
  | { kind: 'joined'; status: string }
  | { kind: 'error'; message: string };

/** 岗位抽屉内的投递入口：已存在非终态记录时置灰并提示当前态，不允许手工填 jobId */
export function JoinApplicationButton({ jobId }: JoinApplicationButtonProps) {
  const [state, setState] = useState<JoinState>({ kind: 'loading' });
  // S54：账号模式下未登录不发私有请求，按钮直接引导登录（S62 会话失效 401 同口径）
  const auth = useAuthSnapshot();
  const needsLogin = needsLoginGate(auth);

  useEffect(() => {
    if (!auth.ready) return;
    if (needsLogin) {
      setState({ kind: 'absent' });
      return;
    }
    let cancelled = false;
    setState({ kind: 'loading' });
    fetchApplications()
      .then((body) => {
        if (cancelled) return;
        const hit = body.items.find((item) => item.jobId === jobId && !isTerminal(item.status));
        setState(hit ? { kind: 'active', status: hit.status } : { kind: 'absent' });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({ kind: 'error', message: err instanceof Error ? err.message : '投递状态查询失败' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, auth.ready, needsLogin]);

  async function handleJoin() {
    setState({ kind: 'loading' });
    try {
      const body = await createApplication(jobId);
      // S10 引导埋点 s4：真实建单成功才打勾（seed 预置记录不走此路径），不改变建单数据流
      markOnboardingStep('s4_track');
      setState({ kind: 'joined', status: (body.item as ApplicationView).status });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'duplicate_active_application') {
        // 并发场景下被其它入口抢先创建：回查一次拿到真实当前态
        const list = await fetchApplications();
        const hit = list.items.find((item) => item.jobId === jobId && !isTerminal(item.status));
        setState(hit ? { kind: 'active', status: hit.status } : { kind: 'error', message: err.message });
      } else {
        setState({ kind: 'error', message: err instanceof Error ? err.message : '加入投递追踪失败' });
      }
    }
  }

  if (needsLogin) {
    return (
      <div className="join-app-box">
        <button
          type="button"
          className="join-app-btn"
          onClick={() => openAuthOverlay('login')}
        >
          登录后加入投递追踪
        </button>
        <p className="join-app-hint">投递记录按账号隔离保存；未登录也可浏览岗位详情。</p>
      </div>
    );
  }

  if (state.kind === 'active' || state.kind === 'joined') {
    return (
      <div className="join-app-box">
        <button type="button" className="join-app-btn join-app-btn-disabled" disabled>
          已在投递追踪 · 当前态：{state.status}
        </button>
        <p className="join-app-hint">同一岗位存在非终态投递记录，流程结束（Offer/拒绝/关闭）后可再次新建。</p>
      </div>
    );
  }

  return (
    <div className="join-app-box">
      <button
        type="button"
        className="join-app-btn"
        disabled={state.kind === 'loading'}
        onClick={handleJoin}
      >
        {state.kind === 'loading' ? '正在核对投递状态…' : '加入投递追踪'}
      </button>
      {state.kind === 'error' && (
        <p className="join-app-hint join-app-hint-error" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'absent' && (
        <p className="join-app-hint">以「待投递」初始态新建记录，可在投递追踪中推进流程。</p>
      )}
    </div>
  );
}
