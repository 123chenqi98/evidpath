// S44 免费额度与会员展示：页眉「免费额度」入口 + 额度说明面板。
// 纪律：
// 1. 只展示「免费额度：已用 X / 共 N 次」、剩余次数、计数口径与用尽提示；
//    不做支付、不做扣费、不做会员权益，会员相关一律标注「暂未开放」，不出现任何可付款按钮。
// 2. 额度是本机 localStorage 计数（evidpath:quota:v1:used），面板固定标注「本地统计，清除浏览器数据会重置」。
// 3. 入口与面板均为 fixed/内联浮层，不占文档流、不锁 body 滚动，不改 .tab-panel 的 640px 锁定。
import { useEffect, useState } from 'react';
import { QUOTA_LOCAL_NOTICE, QUOTA_PLAN_NOTICE, QUOTA_EXHAUSTED_NOTICE } from './quotaModel';
import { useQuotaSnapshot } from './useQuota';

export function QuotaPanel() {
  const quota = useQuotaSnapshot();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  return (
    <div className="quota-center">
      <button
        type="button"
        className="quota-trigger"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`免费额度：${quota.usageText}，${QUOTA_LOCAL_NOTICE}`}
        title={`免费额度：${quota.usageText}`}
        onClick={() => setOpen((value) => !value)}
      >
        <svg
          className="quota-trigger-icon"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path
            d="M8 4.4v3.8l2.5 1.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="quota-trigger-label">
          {quota.exhausted ? '免费额度 已用完' : `免费额度 ${quota.used}/${quota.total}`}
        </span>
      </button>

      <div
        className={['quota-backdrop', open ? 'quota-backdrop-open' : ''].join(' ').trim()}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      <section
        className={['quota-panel', open ? 'quota-panel-open' : ''].join(' ').trim()}
        role="dialog"
        aria-label="免费额度"
        aria-hidden={!open}
      >
        <header className="quota-panel-head">
          <div>
            <h2>免费额度</h2>
            <p>AI 分析次数 · 本机计数 · 无账号无计费</p>
          </div>
          <button
            type="button"
            className="quota-panel-close"
            aria-label="关闭免费额度"
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </header>

        <div className="quota-body">
          <div className="quota-usage">
            <p className="quota-usage-title">{quota.headline}</p>
            <p className="quota-usage-remaining">{quota.remainingText}</p>
            <div className="quota-meter">
              <span
                className={['quota-meter-fill', quota.exhausted ? 'quota-meter-fill-out' : '']
                  .join(' ')
                  .trim()}
                style={{ width: `${Math.round(quota.usedRatio * 100)}%` }}
              />
            </div>
            <p className="quota-usage-note">
              {QUOTA_LOCAL_NOTICE}：这是本机演示计数，不上传服务器、不涉及任何计费；
              换浏览器、隐身模式或清掉站点数据后从头开始。
            </p>
          </div>

          {quota.exhausted && (
            <div className="quota-exhausted" role="status">
              <p className="quota-exhausted-title">{QUOTA_EXHAUSTED_NOTICE}</p>
            </div>
          )}

          <section className="quota-section" aria-labelledby="quota-rule-title">
            <h3 className="quota-section-title" id="quota-rule-title">
              什么情况算一次
            </h3>
            <ul className="quota-rule-list">
              <li>在「循岗助手 → 模型设置」填入你自己的 Base URL / 模型名 / Key，并成功拿到模型回答时，计 1 次。</li>
              <li>没有填 Key 时助手只走内置规则指令（找岗位 / 匹配评分 / 对比 / 查投递进度），不计次。</li>
              <li>请求失败、超时、服务端回落内置规则都不计次；评分与证据链始终由规则引擎产出，不消耗额度。</li>
            </ul>
          </section>

          <section className="quota-section" aria-labelledby="quota-plan-title">
            <h3 className="quota-section-title" id="quota-plan-title">
              会员与付费
            </h3>
            <p className="quota-section-text">
              本项目没有支付通道，因此不做扣费、不做会员权益，也不提供任何付费或「升级会员」按钮。
            </p>
            <p className="quota-plan">
              <span className="quota-plan-badge">{QUOTA_PLAN_NOTICE}</span>
              <span className="quota-plan-text">
                「升级会员」入口暂未开放；后续若接入付费能力会在此明确说明，现在不要把任何金额当成真实售价。
              </span>
            </p>
          </section>
        </div>
      </section>
    </div>
  );
}
