// S21 网申助手页（S27 双品牌化 / S28a 档案本地化）：品牌切换教学区 + 档案字段一键复制区。
// 纪律：
// 1. S28a 起事实源为浏览器本地档案库 browserProfileStore（订阅 + 挂载水合）；本地无档案时防御性调
//    src/lib/api.ts 的 fetchCurrentCandidate 拉种子初始化，保留三态 + cancelled-flag + 失败可重试，本组件不出现直接 fetch。
// 2. 字段映射/全文拼装/双品牌教学步骤/官方链接全部委托 applyKitModel 纯函数与常量；复制只消费 clipboard.copyText 零依赖封装。
// 3. 复制反馈与品牌切换只活在组件内存，不写 storage；反馈槽位固定宽度，复制前后按钮行与页面几何零位移；卸载清理全部 timer。
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { fetchCurrentCandidate } from '@/lib/api';
import { browserProfileStore } from '@/features/profile/profileStore';
import type { Candidate } from '@/types';
import {
  APPLY_BRANDS,
  buildCopyFields,
  buildFullProfileText,
  getApplyBrand,
} from './applyKitModel';
import type { ApplyBrandKey } from './applyKitModel';
import { copyText } from './clipboard';

/** 成功反馈停留时长（ms），落在任务书要求的 1.5–2 秒区间 */
const COPY_FEEDBACK_MS = 1800;

// S28a 组件层时钟：ISO 字符串注入本地档案库；profileStore 模块自身不引用 Date
const defaultProfileClock = () => new Date().toISOString();

type CopyFeedbackKind = 'success' | 'error';

export function ApplyKit() {
  const [profile, setProfile] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // 反馈按字段 key（含区块头 'full'）独立维护，槽位常渲染、仅文案变化
  const [feedback, setFeedback] = useState<Record<string, CopyFeedbackKind>>({});
  const timersRef = useRef<number[]>([]);
  // S27 品牌切换：纯内存态、默认牛客，刷新回默认是预期；不写 localStorage/sessionStorage
  const [brandKey, setBrandKey] = useState<ApplyBrandKey>('nowcoder');
  const activeBrand = getApplyBrand(brandKey);
  // S38：品牌 tab 按钮 ref 集合，roving tabindex 下方向键移动 DOM 焦点用；仅持有两个按钮，不做全文档 querySelector
  const brandTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // S38：WAI-ARIA Tabs（automatic activation）——方向键/Home/End 移动焦点即选中，首尾循环；
  // 与鼠标点击共用同一 setBrandKey，不分叉两套状态；普通 Tab/Shift+Tab 不拦截，走 roving tabindex 自然进出
  function handleBrandTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    const lastIndex = APPLY_BRANDS.length - 1;
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = index === lastIndex ? 0 : index + 1;
        break;
      case 'ArrowLeft':
        nextIndex = index === 0 ? lastIndex : index - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = lastIndex;
        break;
      default:
        return;
    }
    event.preventDefault();
    const targetBrand = APPLY_BRANDS[nextIndex];
    setBrandKey(targetBrand.key);
    brandTabRefs.current[targetBrand.key]?.focus();
  }

  // 档案三态：挂载与手动重载优先读浏览器本地档案，本地缺失时防御性拉种子初始化；
  // cancelled-flag 防竞态，失败可重试
  useEffect(() => {
    let cancelled = false;
    const store = browserProfileStore.init(defaultProfileClock);
    setLoading(true);
    setError(null);
    (async () => {
      try {
        let next = store.getProfile();
        if (!next) {
          const response = await fetchCurrentCandidate();
          if (cancelled) return;
          store.saveProfile(response.item);
          next = response.item;
        }
        if (!cancelled) setProfile(next);
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : '档案加载失败，请刷新重试');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // S28a 订阅本地档案：简历页保存校正/恢复示例后本页字段自动同步，无需手动重载
  useEffect(() => {
    const store = browserProfileStore.init(defaultProfileClock);
    return store.subscribe(() => {
      setProfile(store.getProfile());
    });
  }, []);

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

  // S37：反馈文案携带字段名，aria-live 槽位播报时可分清具体字段（槽位固定宽度，视觉几何不变）
  function feedbackText(key: string, label: string): string {
    const kind = feedback[key];
    if (kind === 'success') return `已复制${label}`;
    if (kind === 'error') return `${label}复制失败，请手动选择`;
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
      {/* ---- 插件教学区（S27 双品牌切换） ---- */}
      <div className="apply-kit-guide">
        <div className="job-pool-head">
          <h3>{activeBrand.name} · 插件教学与档案一键复制</h3>
          <p>
            切换品牌查看对应第三方扩展的官方入口与五步教学；本页只提供教学指引与档案字段复制工具，不开发、不打包、不联动任何浏览器插件。
          </p>
        </div>

        <div
          className="apply-kit-brand-tabs"
          role="tablist"
          aria-label="网申助手品牌切换"
          aria-orientation="horizontal"
        >
          {APPLY_BRANDS.map((brand, index) => (
            <button
              key={brand.key}
              ref={(el) => {
                brandTabRefs.current[brand.key] = el;
              }}
              id={`apply-kit-tab-${brand.key}`}
              type="button"
              role="tab"
              aria-selected={brand.key === activeBrand.key}
              aria-controls={`apply-kit-panel-${brand.key}`}
              // S38 roving tabindex：仅选中品牌入 Tab 序列（整个 tablist 只停一次），其余 -1 靠方向键到达
              tabIndex={brand.key === activeBrand.key ? 0 : -1}
              className={`apply-kit-brand-tab${
                brand.key === activeBrand.key ? ' apply-kit-brand-tab-active' : ''
              }`}
              // 阻止鼠标点击产生焦点滚动，保证切换前后 scrollY 零位移（键盘 Tab 焦点不受影响）
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setBrandKey(brand.key)}
              onKeyDown={(event) => handleBrandTabKeyDown(event, index)}
            >
              {brand.tabLabel}
            </button>
          ))}
        </div>

        {/* 两个关联目标始终存在；未选中面板隐藏且没有可聚焦的内容。 */}
        {APPLY_BRANDS.filter((brand) => brand.key !== activeBrand.key).map((brand) => (
          <div
            key={brand.key}
            role="tabpanel"
            id={`apply-kit-panel-${brand.key}`}
            aria-labelledby={`apply-kit-tab-${brand.key}`}
            hidden
          />
        ))}
        <div
          key={activeBrand.key}
          role="tabpanel"
          id={`apply-kit-panel-${activeBrand.key}`}
          aria-labelledby={`apply-kit-tab-${activeBrand.key}`}
          tabIndex={0}
        >
          <ol className="apply-kit-steps">
            {activeBrand.guideSteps.map((step, index) => (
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
            牛客网申助手与 NextOffer 网申一键填表均为第三方浏览器扩展，本页仅提供其官方入口与教学说明，不开发、不打包、不联动任何插件；安装前请自行评估扩展的权限、评价与隐私政策。
          </p>

          <div className="apply-kit-store-grid">
            <a
              className="apply-kit-store-card"
              href={activeBrand.storeUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="apply-kit-store-label">{activeBrand.name} · Chrome 网上应用店</span>
              <span className="apply-kit-store-hint">{activeBrand.storeHint}</span>
              <span className="apply-kit-store-go">前往 Chrome 商店 ↗</span>
            </a>
            <a
              className="apply-kit-store-card"
              href={activeBrand.introUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="apply-kit-store-label">{activeBrand.name} · 官方教学页</span>
              <span className="apply-kit-store-hint">{activeBrand.introHint}</span>
              <span className="apply-kit-store-go">查看官方教学 ↗</span>
            </a>
          </div>
        </div>
      </div>

      {/* ---- 档案字段一键复制区 ---- */}
      <div className="apply-kit-copy">
        <div className="job-pool-head">
          <h3>档案字段一键复制</h3>
          <p>
            内容来自「我的档案」已保存数据（保存在本机浏览器的本地档案）；复制仅写入本机剪贴板，不会上传任何第三方。
          </p>
          <div className="apply-kit-copy-head-row">
            <span className={feedbackClassName('full')} aria-live="polite">
              {feedbackText('full', '全部档案')}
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
                    {feedbackText(field.key, field.label)}
                  </span>
                  <button
                    type="button"
                    className="resume-upload-btn"
                    // S37：视觉文字仍为「复制」，aria-label 补全字段名，读屏单独浏览按钮可区分字段且盒尺寸不变
                    aria-label={`复制${field.label}`}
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
