import { useEffect, useRef, useState } from 'react';
import type { Job, ParsedJobProfile } from '@/types';
import { fetchParsedJob } from '@/lib/api';
import { JoinApplicationButton } from '@/features/applications/JoinApplicationButton';
import { buildDrawerAnchors, resolveDeadlineStatus } from './jobTableModel';
import type { DrawerSectionKey } from './jobTableModel';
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
  // S33：解析失败后的「重新解析」只靠本地 tick 重跑同一个 fetchParsedJob 流程，不新增接口、不引依赖
  const [reloadTick, setReloadTick] = useState(0);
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
    // reloadTick 仅服务 S33 重试：自增即按同一 job.id 重走完整解析流程（重置三态后再次 fetchParsedJob）
  }, [job.id, reloadTick]);

  // S32 模态抽屉焦点管理（WAI-ARIA dialog 模式）。
  // 本 effect 只在挂载/卸载时运行一次：fetchParsedJob 的 loading/error/profile 重渲染不会重跑，
  // 因此异步内容加载、三态切换都不会重新移动焦点（异步不抢焦）。
  const panelRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // S40 分区锚点：滚动只发生在抽屉内容容器内部，页面 scrollY 与布局零位移
  const bodyRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Partial<Record<DrawerSectionKey, HTMLElement | null>>>({});
  const registerSection = (key: DrawerSectionKey) => (node: HTMLElement | null) => {
    sectionRefs.current[key] = node;
  };
  // 只输出当前真实存在的分区，绝不生成点了会落空的死锚点
  const anchors = buildDrawerAnchors({
    isRemote,
    hasProfile: profile !== null,
    hasRiskClues: (profile?.riskClues.length ?? 0) > 0,
  });
  const handleAnchorJump = (key: DrawerSectionKey) => {
    const body = bodyRef.current;
    const target = sectionRefs.current[key];
    if (!body || !target) return;
    const delta = target.getBoundingClientRect().top - body.getBoundingClientRect().top;
    body.scrollTop += delta - 8;
    // 键盘 / 读屏：焦点同步落到目标区块；preventScroll 避免浏览器二次滚动覆盖上面的定位
    target.focus({ preventScroll: true });
  };
  // 重试按钮会在加载时卸载，先将焦点交给抽屉内持续存在的关闭按钮。
  const handleRetry = () => {
    closeButtonRef.current?.focus({ preventScroll: true });
    setReloadTick((tick) => tick + 1);
  };
  // 挂载期 effect 依赖为空，用 ref 调用最新 onClose，避免闭包过期
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    // 挂载瞬间背景触发按钮（「详情」/岗位标题按钮）仍是 document.activeElement，先保存为归还目标
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // 打开即聚焦关闭键，不让焦点残留在背景控件
    closeButtonRef.current?.focus();

    const panel = panelRef.current;
    if (!panel) {
      return () => {
        if (previouslyFocused?.isConnected) previouslyFocused.focus();
      };
    }

    // 收集抽屉内当前可聚焦元素：原生可聚焦标签 + 显式 tabindex；
    // 统一过滤 disabled / aria-disabled（含 S31 截止禁用投递控件）/ hidden / 不可见元素
    const collectFocusable = (): HTMLElement[] => {
      const candidates = panel.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      return Array.from(candidates).filter((element) => {
        if (element.hasAttribute('disabled')) return false;
        if (element.getAttribute('aria-disabled') === 'true') return false;
        if (element.hidden) return false;
        // display:none 等不可见元素 offsetParent 为 null（position:fixed 元素例外）
        if (element.offsetParent === null && getComputedStyle(element).position !== 'fixed') {
          return false;
        }
        return true;
      });
    };

    const handlePanelKeyDown = (event: KeyboardEvent) => {
      // 保留既有 Escape 关闭行为，并入同一键盘 effect
      if (event.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusables = collectFocusable();
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const focusInside = active instanceof HTMLElement && panel.contains(active);

      if (event.shiftKey) {
        // 首元素 Shift+Tab 回到末元素；焦点异常越界时同样拉回末元素
        if (!focusInside || active === first) {
          event.preventDefault();
          last.focus();
        }
      } else {
        // 末元素 Tab 回到首元素
        if (!focusInside || active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    // 陷阱监听挂在抽屉容器上：焦点已在挂载时移入且被循环限定，键盘事件不会漏到背景
    panel.addEventListener('keydown', handlePanelKeyDown);
    return () => {
      panel.removeEventListener('keydown', handlePanelKeyDown);
      // 清理函数覆盖任何卸载路径（Esc / 关闭键 / backdrop 点击 / 父级卸载），统一归还原触发按钮
      if (previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        ref={panelRef}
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
          <button
            ref={closeButtonRef}
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="关闭详情"
          >
            ×
          </button>
        </header>

        {/* S40 分区锚点：抽屉很长时一键跳到风险线索 / 匹配分析 / 面试题单等分区，不用长滚 */}
        {anchors.length > 0 && (
          <nav className="drawer-anchor-bar" aria-label="详情分区跳转">
            {anchors.map((anchor) => (
              <button
                key={anchor.key}
                type="button"
                className="drawer-anchor-btn"
                onClick={() => handleAnchorJump(anchor.key)}
              >
                {anchor.label}
              </button>
            ))}
          </nav>
        )}

        <div className="drawer-body" ref={bodyRef}>
          {loading && <div className="drawer-status">正在用本地规则解析 JD 原文…</div>}
          {error && (
            <>
              <div className="drawer-status drawer-status-error" role="alert">
                {error}
              </div>
              {/* S33：远程岗解析失败时提供重试，复用全站既有错误重试按钮范式；种子岗错误态保持原样、最小改动 */}
              {isRemote && (
                <button
                  type="button"
                  className="cluster-btn cluster-btn-secondary dashboard-retry-btn"
                  onClick={handleRetry}
                >
                  重新解析
                </button>
              )}
            </>
          )}

          {/* S33 远程岗官方投递区：数据只来自岗位快照 job.origin，与 JD 解析三态解耦——
              loading/error/profile 任一状态下都保留投递入口与公告链接；截止门禁仍完全遵循 S31 三态 */}
          {isRemote && (
            <section
              className="drawer-section remote-apply-box"
              ref={registerSection('apply')}
              tabIndex={-1}
            >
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

          {/* S33：JD 原文是岗位数据自带字段（job.jdRawText），本不依赖解析结果；
              远程岗在 loading/error/profile 任一状态都可回看原文，避免解析失败丢失信息 */}
          {isRemote && (
            <section className="drawer-section" ref={registerSection('jd')} tabIndex={-1}>
              <h3>JD 原文</h3>
              <p className="jd-raw-text">{job.jdRawText}</p>
            </section>
          )}

          {profile && (
            <>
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
                <section className="drawer-section drawer-risk" ref={registerSection('risk')} tabIndex={-1}>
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
                <section className="drawer-section drawer-risk" ref={registerSection('risk')} tabIndex={-1}>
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
                <section className="drawer-section" ref={registerSection('match')} tabIndex={-1}>
                  <h3>匹配分析 · 混合评分引擎</h3>
                  <MatchAnalysis jobId={job.id} />
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section" ref={registerSection('plan')} tabIndex={-1}>
                  <h3>定向简历方案 · 四步证据链驱动</h3>
                  <TargetedPlan jobId={job.id} />
                </section>
              )}

              {!isRemote && (
                <section className="drawer-section" ref={registerSection('interview')} tabIndex={-1}>
                  <h3>文字版面试题单 · 仅文字题与应答要点</h3>
                  <InterviewPrepPanel jobId={job.id} />
                </section>
              )}

              {/* 种子岗 JD 原文维持既有 profile 门禁与结构不变；远程岗原文已在上方解耦展示，此处不再重复渲染 */}
              {!isRemote && (
                <section className="drawer-section" ref={registerSection('jd')} tabIndex={-1}>
                  <h3>JD 原文</h3>
                  <p className="jd-raw-text">{job.jdRawText}</p>
                </section>
              )}

              <section className="drawer-section" ref={registerSection('parsed')} tabIndex={-1}>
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
