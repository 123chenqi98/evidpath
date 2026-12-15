// S60 网申助手页：可视化四节点链路 + 品牌卡切换 + 档案完善度卡（不再提供任何复制能力）。
// 纪律：
// 1. 事实源为浏览器本地档案库 browserProfileStore（订阅 + 挂载读取）；本页不触网、不写 storage。
// 2. 链路节点、品牌文案、官方入口与完善度判定全部委托 applyKitModel 纯函数与常量；本组件只做渲染。
// 3. 示意图全部内联 SVG（只用既有 :root token 上色），不引入外部图片或字体；
//    外链点击只在本组件，统一 target=_blank + rel=noopener noreferrer。
// 4. 品牌切换与链路展开只活在组件内存；去简历页复用站内既有地址化导航 goToResume，不另起第二套路由。
import { useEffect, useState } from 'react';
import { browserProfileStore } from '@/features/profile/profileStore';
import { goToResume } from '@/components/jobPicker/decisionContext';
import type { Candidate } from '@/types';
import {
  APPLY_BRANDS,
  buildProfileCompleteness,
  getApplyBrand,
} from './applyKitModel';
import type { ApplyBrandKey, ApplyChainIllustration } from './applyKitModel';

// 组件层时钟：ISO 字符串注入本地档案库；profileStore 模块自身不引用 Date
const defaultProfileClock = () => new Date().toISOString();

/** 浏览器窗口示意骨架：四个节点共用同一套窗口语言，差异只在窗内内容 */
function BrowserChrome() {
  return (
    <>
      <rect x="8" y="8" width="144" height="80" rx="8" className="apply-art-frame" />
      <line x1="8" y1="26" x2="152" y2="26" className="apply-art-line" />
      <circle cx="18" cy="17" r="2.2" className="apply-art-dot" />
      <circle cx="26" cy="17" r="2.2" className="apply-art-dot" />
      <circle cx="34" cy="17" r="2.2" className="apply-art-dot" />
      <rect x="44" y="13" width="62" height="9" rx="4.5" className="apply-art-field" />
    </>
  );
}

const ART_LABEL: Record<ApplyChainIllustration, string> = {
  extension: '示意图：浏览器工具栏出现扩展图标',
  browser: '示意图：浏览器窗口打开招聘官网',
  fields: '示意图：表单字段被扩展高亮填充',
  submit: '示意图：核对无误后点击提交',
};

/** 四张内联 SVG 示意图：扩展图标 / 浏览器窗口 / 表单字段高亮 / 提交按钮 */
function ChainIllustration({ kind }: { kind: ApplyChainIllustration }) {
  return (
    <svg
      className="apply-chain-art"
      viewBox="0 0 160 96"
      role="img"
      aria-label={ART_LABEL[kind]}
      focusable="false"
    >
      <BrowserChrome />
      {kind === 'extension' && (
        <>
          <rect x="126" y="12" width="16" height="11" rx="3" className="apply-art-accent-soft" />
          <path d="M131 17.5h6" className="apply-art-accent-line" />
          <path d="M108 44c6-7 12-12 17-15" className="apply-art-dashed" />
          <path d="M122 26l6 1-3-5" className="apply-art-accent-line" />
          <rect x="38" y="36" width="72" height="44" rx="6" className="apply-art-card" />
          <rect x="50" y="44" width="22" height="22" rx="5" className="apply-art-accent-soft" />
          <path d="M61 48v14M54 55h14" className="apply-art-accent-line" />
          <rect x="82" y="47" width="20" height="5" rx="2.5" className="apply-art-block" />
          <rect x="82" y="57" width="14" height="4" rx="2" className="apply-art-block" />
        </>
      )}
      {kind === 'browser' && (
        <>
          <rect x="20" y="34" width="120" height="14" rx="4" className="apply-art-accent-soft" />
          <rect x="26" y="38" width="42" height="6" rx="3" className="apply-art-inner-bar" />
          <rect x="20" y="54" width="80" height="6" rx="3" className="apply-art-block" />
          <rect x="20" y="64" width="64" height="6" rx="3" className="apply-art-block" />
          <rect x="20" y="74" width="80" height="6" rx="3" className="apply-art-block" />
          <rect x="110" y="52" width="30" height="28" rx="5" className="apply-art-card" />
          <path d="M116 60h18M116 66h12M116 72h16" className="apply-art-muted-line" />
        </>
      )}
      {kind === 'fields' && (
        <>
          <rect x="16" y="34" width="92" height="14" rx="3" className="apply-art-field" />
          <rect x="16" y="54" width="92" height="14" rx="3" className="apply-art-field-active" />
          <path d="M21 61l3 3 5-6" className="apply-art-check" />
          <rect x="34" y="59" width="64" height="5" rx="2.5" className="apply-art-inner-bar" />
          <rect x="16" y="74" width="92" height="10" rx="3" className="apply-art-field" />
          <rect x="118" y="32" width="30" height="54" rx="5" className="apply-art-card" />
          <circle cx="133" cy="42" r="5.5" className="apply-art-accent-soft" />
          <path d="M130.5 42l2 2 3.5-4" className="apply-art-check" />
          <path d="M122 54h20M122 60h14M122 66h18M122 72h10" className="apply-art-muted-line" />
        </>
      )}
      {kind === 'submit' && (
        <>
          <rect x="16" y="34" width="70" height="12" rx="3" className="apply-art-field" />
          <path d="M90 40l3 3 5-6" className="apply-art-check" />
          <rect x="16" y="52" width="70" height="12" rx="3" className="apply-art-field" />
          <path d="M90 58l3 3 5-6" className="apply-art-check" />
          <rect x="16" y="72" width="46" height="6" rx="3" className="apply-art-block" />
          <rect x="84" y="66" width="52" height="18" rx="5" className="apply-art-primary-fill" />
          <text x="110" y="78" textAnchor="middle" className="apply-art-on-primary">
            提交
          </text>
          <circle cx="134" cy="40" r="7" className="apply-art-accent-soft" />
          <path d="M130.5 40l2.5 2.5 4.5-5" className="apply-art-check" />
        </>
      )}
    </svg>
  );
}

export function ApplyKit() {
  const [profile, setProfile] = useState<Candidate | null>(null);
  // 品牌切换：纯内存态、默认牛客；默认选中保证链路区永远有内容，不出现空面板
  const [brandKey, setBrandKey] = useState<ApplyBrandKey>('nowcoder');
  const activeBrand = getApplyBrand(brandKey);
  const completeness = buildProfileCompleteness(profile);

  // 本地档案订阅：简历页保存校正后本页完善度自动同步，无需手动重载
  useEffect(() => {
    const store = browserProfileStore.init(defaultProfileClock);
    setProfile(store.getProfile());
    return store.subscribe(() => {
      setProfile(store.getProfile());
    });
  }, []);

  const profileHint = completeness.complete
    ? '姓名、学历、届别、目标方向、技能与经历都已保存，扩展填充后可逐项对照。'
    : profile === null
      ? '还没有保存过求职档案：上传一次 PDF 并保存后，这里会显示具体缺哪几项。'
      : `还缺 ${completeness.missingLabels.join('、')}，补齐后扩展填充与岗位评分都会更准。`;

  return (
    <section className="apply-kit">
      <div className="job-pool-head">
        <h2>网申助手</h2>
        <p>四步走完一次网申，下方链路写清每一步在页面上会发生什么。</p>
      </div>

      <div className="apply-kit-guide">
        <div className="apply-kit-guide-head">
          <h3>网申链路</h3>
          <p>先选浏览器里装的扩展，再按四步走；品牌切换会同步更新链路文案与官方入口。</p>
        </div>

        <div className="apply-kit-brand-cards" role="group" aria-label="网申助手品牌切换">
          {APPLY_BRANDS.map((brand) => {
            const active = brand.key === activeBrand.key;
            return (
              <button
                key={brand.key}
                type="button"
                aria-pressed={active}
                className={`apply-kit-brand-card${active ? ' apply-kit-brand-card-active' : ''}`}
                // 阻止鼠标点击产生焦点滚动，保证切换前后 scrollY 零位移（键盘焦点不受影响）
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setBrandKey(brand.key)}
              >
                <span className="apply-kit-brand-card-name">{brand.shortName}</span>
                <span className="apply-kit-brand-card-hint">{brand.cardHint}</span>
              </button>
            );
          })}
        </div>

        <ol className="apply-chain" aria-label={`${activeBrand.name} 四步网申链路`}>
          {activeBrand.chain.map((node, index) => (
            <li className="apply-chain-node" key={node.key}>
              <span className="apply-chain-index" aria-hidden="true">
                {index + 1}
              </span>
              <div className="apply-chain-body">
                <h4>{node.title}</h4>
                <p>{node.desc}</p>
                <div className="apply-chain-art-wrap">
                  <ChainIllustration kind={node.illustration} />
                </div>
                <p className="apply-chain-expect">
                  <span className="apply-chain-expect-label">这一步你会看到</span>
                  {node.expect}
                </p>
              </div>
              {index < activeBrand.chain.length - 1 && (
                <span className="apply-chain-arrow" aria-hidden="true" />
              )}
            </li>
          ))}
        </ol>

        <p className="apply-kit-notice">
          两个扩展均为第三方产品：本站只给官方入口与步骤说明，安装前请自行评估权限、评价与隐私政策。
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

      {/* ---- 档案完善度：只回答「完整 / 缺什么」，不提供任何复制 ---- */}
      <div className="apply-kit-profile">
        <div className="apply-kit-profile-main">
          <div className="apply-kit-profile-head">
            <h3 className="apply-kit-profile-title">档案完善度</h3>
            <span
              className={`apply-kit-profile-pill${
                completeness.complete ? ' apply-kit-profile-pill-ok' : ''
              }`}
            >
              {completeness.complete ? '已完善' : '未完善'}
            </span>
          </div>
          <p className="apply-kit-profile-hint">{profileHint}</p>
        </div>
        <button
          type="button"
          className="resume-upload-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={goToResume}
        >
          去简历页{completeness.complete ? '查看' : '完善'}
        </button>
      </div>
    </section>
  );
}
