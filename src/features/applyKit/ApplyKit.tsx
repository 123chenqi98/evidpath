// S21 网申助手页：插件教学区 + 档案字段一键复制区。
// 纪律：
// 1. 数据只走 src/lib/api.ts 的 fetchCurrentCandidate（三态 + cancelled-flag + 失败可重试），本组件不出现直接 fetch。
// 2. 字段映射/全文拼装/教学步骤/商店链接全部委托 applyKitModel 纯函数与常量；复制只消费 clipboard.copyText 零依赖封装。
// 3. 复制反馈只活在组件内存，不写 storage；反馈槽位固定宽度，复制前后按钮行与页面几何零位移；卸载清理全部 timer。
import { useEffect, useRef, useState } from 'react';
import { fetchCurrentCandidate } from '@/lib/api';
import type { Candidate } from '@/types';
import {
  APPLY_GUIDE_STEPS,
  PLUGIN_STORE_LINKS,
  buildCopyFields,
  buildFullProfileText,
} from './applyKitModel';
import { copyText } from './clipboard';

/** 成功反馈停留时长（ms），落在任务书要求的 1.5–2 秒区间 */
const COPY_FEEDBACK_MS = 1800;

type CopyFeedbackKind = 'success' | 'error';

export function ApplyKit() {
  const [profile, setProfile] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // 反馈按字段 key（含区块头 'full'）独立维护，槽位常渲染、仅文案变化
  const [feedback, setFeedback] = useState<Record<string, CopyFeedbackKind>>({});
  const timersRef = useRef<number[]>([]);

  // 档案三态：挂载与手动重载重拉，cancelled-flag 防竞态，失败可重试
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchCurrentCandidate()
      .then((response) => {
        if (!cancelled) setProfile(response.item);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '档案加载失败，请刷新重试');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // 卸载清理全部反馈 timer，杜绝卸载后 setState
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  async function handleCopy(key: string, text: string) {
    const ok = await copyText(text);
    setFeedback((prev) => ({ ...prev, [key]: ok ? 'success' : 'error' }));
    if (ok) {
      const timer = window.setTimeout(() => {
        setFeedback((prev) => {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }, COPY_FEEDBACK_MS);
      timersRef.current.push(timer);
    }
  }

  function feedbackText(key: string): string {
    const kind = feedback[key];
    if (kind === 'success') return '已复制';
    if (kind === 'error') return '复制失败，请手动选择文本';
    return '';
  }

  function feedbackClassName(key: string): string {
    return feedback[key] === 'error'
      ? 'apply-kit-feedback apply-kit-feedback-error'
      : 'apply-kit-feedback';
  }

  const fields = profile ? buildCopyFields(profile) : [];
  const fullText = buildFullProfileText(fields);
  const hasNonEmptyField = fields.some((field) => field.value !== '');

  return (
    <section className="apply-kit">
      {/* ---- 插件教学区 ---- */}
      <div className="apply-kit-guide">
        <div className="job-pool-head">
          <h3>网申助手 · 插件教学与档案一键复制</h3>
          <p>
            按下面五步配合第三方自动填充扩展完成网申填表；本页只提供教学指引与档案字段复制工具，不开发、不打包任何浏览器插件。
          </p>
        </div>

        <ol className="apply-kit-steps">
          {APPLY_GUIDE_STEPS.map((step, index) => (
            <li className="apply-kit-step" key={step.title}>
              <span className="apply-kit-step-index" aria-hidden="true">
                {index + 1}
              </span>
              <div className="apply-kit-step-body">
                <h4>{step.title}</h4>
                <p>{step.desc}</p>
              </div>
            </li>
          ))}
        </ol>

        <p className="apply-kit-notice">
          本产品不提供浏览器插件，也不与任何具体扩展联动；以下为第三方商店的 autofill
          搜索入口，扩展均由第三方开发者提供，安装前请自行评估其权限、评价与隐私政策。
        </p>

        <div className="apply-kit-store-grid">
          {PLUGIN_STORE_LINKS.map((link) => (
            <a
              key={link.key}
              className="apply-kit-store-card"
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="apply-kit-store-label">{link.label}</span>
              <span className="apply-kit-store-hint">{link.hint}</span>
              <span className="apply-kit-store-go">前往搜索页 ↗</span>
            </a>
          ))}
        </div>
      </div>

      {/* ---- 档案字段一键复制区 ---- */}
      <div className="apply-kit-copy">
        <div className="job-pool-head">
          <h3>档案字段一键复制</h3>
          <p>
            内容来自「我的档案」已保存数据（接口 GET /api/candidate）；复制仅写入本机剪贴板，不会上传任何第三方。
          </p>
          <div className="apply-kit-copy-head-row">
            <span className={feedbackClassName('full')} aria-live="polite">
              {feedbackText('full')}
            </span>
            <button
              type="button"
              className="filter-reset"
              disabled={!hasNonEmptyField}
              // 阻止鼠标点击产生焦点滚动，保证点击前后 scrollY 零位移（键盘 Tab 焦点不受影响）
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void handleCopy('full', fullText)}
            >
              复制全部档案
            </button>
          </div>
        </div>

        {loading && <div className="drawer-status">正在加载已保存档案…</div>}

        {!loading && error && (
          <div className="catalog-banner catalog-banner-error" role="alert">
            <strong>档案加载失败</strong>
            <span>{error}</span>
            <button
              type="button"
              className="filter-reset"
              onClick={() => setReloadTick((tick) => tick + 1)}
            >
              重新加载
            </button>
          </div>
        )}

        {!loading && !error && profile && (
          <ul className="apply-kit-field-list">
            {fields.map((field) => (
              <li key={field.key} className="apply-kit-field-card">
                <div className="apply-kit-field-main">
                  <span className="apply-kit-field-label">{field.label}</span>
                  <span
                    className={
                      field.value === ''
                        ? 'apply-kit-field-value apply-kit-field-empty'
                        : 'apply-kit-field-value'
                    }
                  >
                    {field.value === '' ? '暂无内容' : field.value}
                  </span>
                </div>
                <div className="apply-kit-field-actions">
                  <span className={feedbackClassName(field.key)} aria-live="polite">
                    {feedbackText(field.key)}
                  </span>
                  <button
                    type="button"
                    className="resume-upload-btn"
                    disabled={field.value === ''}
                    // 同上：鼠标点击不抢焦点、不引发滚动位移，键盘 Tab 焦点不受影响
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void handleCopy(field.key, field.value)}
                  >
                    复制
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
