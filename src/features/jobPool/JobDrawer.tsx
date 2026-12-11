import { useEffect, useState } from 'react';
import type { Job, ParsedJobProfile } from '@/types';
import { fetchParsedJob } from '@/lib/api';
import { JoinApplicationButton } from '@/features/applications/JoinApplicationButton';
import { resolveDeadlineStatus } from './jobTableModel';
import { MatchAnalysis } from './MatchAnalysis';
import { TargetedPlan } from './TargetedPlan';
import { InterviewPrepPanel } from './InterviewPrepPanel';

interface JobDrawerProps {
  job: Job;
  onClose: () => void;
  onLaunchCluster: (jobId: string) => void;
}

export function JobDrawer({ job, onClose, onLaunchCluster }: JobDrawerProps) {
  const [profile, setProfile] = useState<ParsedJobProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isRemote = job.origin?.kind === 'remote';
  // S31：截止三态复用纯函数（默认当前时钟）；unknown（含「招满即止」/缺省）不臆断、不拦截
  const deadlineStatus = resolveDeadlineStatus(job.origin?.deadline);
  const isDeadlineClosed = isRemote && deadlineStatus === 'closed';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setProfile(null);
    fetchParsedJob(job.id)
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '解析失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [job.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label={`${job.title} 解析详情`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="drawer-head">
          <div>
            <h2 className="drawer-title">{job.title}</h2>
            <p className="drawer-subtitle">{job.company}</p>
            {isRemote && (
              <p className="job-origin-line">
                <span className="job-origin-badge">{job.origin?.sourceLabel}</span>
              </p>
            )}
          </div>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="关闭详情">
            ×
          </button>
        </header>

        <div className="drawer-body">
          {loading && <div className="drawer-status">正在用本地规则解析 JD 原文…</div>}
          {error && (
            <div className="drawer-status drawer-status-error" role="alert">
              {error}
            </div>
          )}

          {profile && (
            <>
              {/* S16 远程岗模式：真实外链投递承接，不走本地投递状态机与评分/决策引擎 */}
              {isRemote && (
                <section className="drawer-section remote-apply-box">
                  <h3>真实外链投递 · 不进本地状态机</h3>
                  {isDeadlineClosed ? (
                    <>
                      {/* S31：明确已截止不引导投递——复用既有禁用按钮视觉与 aria-disabled，无 href 不可跳转 */}
                      <a
                        className="remote-apply-btn remote-apply-btn-disabled"
                        role="link"
                        aria-disabled="true"
                      >
                        去官方入口投递
                      </a>
                      <p className="remote-apply-note">
                        该岗位网申已截止，投递入口已关闭、不再引导投递；请查看公告原文了解后续安排。
                      </p>
                    </>
                  ) : job.origin?.applyUrl ? (
                    <a
                      className="remote-apply-btn"
                      href={job.origin.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      去官方入口投递
                    </a>
                  ) : (
                    <>
                      <a
                        className="remote-apply-btn remote-apply-btn-disabled"
                        role="link"
                        aria-disabled="true"
                      >
                        去官方入口投递
                      </a>
                      <p className="remote-apply-note">
                        该岗位暂未提供官方投递链接，请以公告原文入口为准。
                      </p>
                    </>
                  )}
                  <div className="remote-apply-meta">
                    {job.origin?.deadline && (
                      <span className="remote-apply-deadline">
                        投递截止：{job.origin.deadline}
                      </span>
                    )}
                    {job.origin?.announcementUrl && (
                      <a
                        className="remote-apply-link"
                        href={job.origin.announcementUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        查看公告原文
                      </a>
                    )}
                  </div>
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section">
                  <h3>投递看板 · 本地状态机跟踪</h3>
                  <JoinApplicationButton jobId={job.id} />
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section">
                  <h3>求职决策 Agent 集群 · 五角色门禁编排</h3>
                  <div className="join-app-box">
                    <button
                      type="button"
                      className="cluster-launch-btn"
                      onClick={() => onLaunchCluster(job.id)}
                    >
                      启动决策集群
                    </button>
                    <p className="join-app-hint">带当前岗位进入「决策集群」Tab，逐阶段人工签批后产出岗位备战包。</p>
                  </div>
                </section>
              )}

              {/* 种子岗风险区块：保持既有条件渲染与证据结构原样 */}
              {!isRemote && profile.riskClues.length > 0 && (
                <section className="drawer-section drawer-risk">
                  <h3>风险线索 · 置顶核验</h3>
                  <div className="risk-tag-row">
                    {profile.riskClues.map((clue) => (
                      <span key={clue.keyword} className="risk-tag">
                        {clue.label}
                      </span>
                    ))}
                  </div>
                  <ul className="risk-evidence-list">
                    {profile.riskClues.map((clue) => (
                      <li key={clue.keyword} className="risk-evidence-item">
                        <span className="risk-evidence-label">{clue.label}</span>
                        <span className="risk-evidence-quote">「{clue.evidence}」</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* 远程岗风险区块：解析为空时如实提示，不造假线索 */}
              {isRemote && (
                <section className="drawer-section drawer-risk">
                  <h3>风险线索 · 置顶核验</h3>
                  {profile.riskClues.length > 0 ? (
                    <>
                      <div className="risk-tag-row">
                        {profile.riskClues.map((clue) => (
                          <span key={clue.keyword} className="risk-tag">
                            {clue.label}
                          </span>
                        ))}
                      </div>
                      <ul className="risk-evidence-list">
                        {profile.riskClues.map((clue) => (
                          <li key={clue.keyword} className="risk-evidence-item">
                            <span className="risk-evidence-label">{clue.label}</span>
                            <span className="risk-evidence-quote">「{clue.evidence}」</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p className="remote-apply-note">暂未识别到风险线索，请结合公告原文自行核验。</p>
                  )}
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section">
                  <h3>匹配分析 · 混合评分引擎</h3>
                  <MatchAnalysis jobId={job.id} />
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section">
                  <h3>定向简历方案 · 四步证据链驱动</h3>
                  <TargetedPlan jobId={job.id} />
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section">
                  <h3>文字版面试题单 · 仅文字题与应答要点</h3>
                  <InterviewPrepPanel jobId={job.id} />
                </section>
              )}

              <section className="drawer-section">
                <h3>JD 原文</h3>
                <p className="jd-raw-text">{job.jdRawText}</p>
              </section>

              <section className="drawer-section">
                <h3>结构化解析 · {profile.parserVersion}</h3>

                <div className="gate-row">
                  <span className="gate-chip">
                    学历门槛<b>{profile.hardGates.education ?? '未提及'}</b>
                  </span>
                  <span className="gate-chip">
                    毕业届别<b>{profile.hardGates.cohort ?? '未提及'}</b>
                  </span>
                  <span className="gate-chip">
                    工作城市<b>{profile.hardGates.city ?? '未提及'}</b>
                  </span>
                </div>

                <div className="parsed-grid">
                  <div>
                    <h4 className="parsed-subhead">职责要点</h4>
                    <ul className="parsed-list">
                      {profile.responsibilityPoints.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <h4 className="parsed-subhead">要求要点</h4>
                    <ul className="parsed-list">
                      {profile.requirementPoints.map((point) => (
                        <li key={point}>{point}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <h4 className="parsed-subhead">必备技能词集</h4>
                <div className="job-skill-row">
                  {profile.requiredSkills.map((skill) => (
                    <span key={skill} className="skill-tag">
                      {skill}
                    </span>
                  ))}
                </div>

                {profile.preferredSkills.length > 0 && (
                  <>
                    <h4 className="parsed-subhead">加分技能词集</h4>
                    <div className="job-skill-row">
                      {profile.preferredSkills.map((skill) => (
                        <span key={skill} className="skill-tag skill-tag-preferred">
                          {skill}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
