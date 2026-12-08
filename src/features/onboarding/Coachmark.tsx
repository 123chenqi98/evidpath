// S10 coachmark：锚定侧边栏当前使命项的就地高亮提示。
// 无遮罩、不截获外部点击（除卡片自身外页面元素照常可操作），ESC 关闭本次引导。
// 采用 fixed 定位 + 锚点矩形实时计算：侧栏内部滚动容器存在 overflow 裁剪，
// fixed 可脱离裁剪且不占文档流，出现/消失对页面 scrollY 零影响。
import { useEffect, useLayoutEffect, useState } from 'react';
import { ONBOARDING_STEP_COPY, type OnboardingStepKey } from './onboardingStore';

/** 与 global.css 的窄屏断点保持一致 */
const NARROW_BREAKPOINT = 960;
const CARD_MARGIN = 12;

interface CoachmarkPosition {
  top: number;
  left: number;
}

interface CoachmarkProps {
  stepKey: OnboardingStepKey;
  onDismiss: () => void;
}

export function Coachmark({ stepKey, onDismiss }: CoachmarkProps) {
  const [pos, setPos] = useState<CoachmarkPosition | null>(null);

  useLayoutEffect(() => {
    function computePosition() {
      const anchor = document.querySelector<HTMLElement>(`[data-coach-anchor="${stepKey}"]`);
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const narrow = window.innerWidth <= NARROW_BREAKPOINT;
      if (narrow) {
        // 窄屏：芯片条下方展开，左右不超出视口
        const cardWidth = Math.min(280, window.innerWidth - CARD_MARGIN * 2);
        const left = Math.min(
          Math.max(CARD_MARGIN, rect.left),
          window.innerWidth - cardWidth - CARD_MARGIN,
        );
        setPos({ top: rect.bottom + 6, left });
      } else {
        // 桌面：当前导航项右侧浮出
        setPos({ top: rect.top, left: rect.right + 10 });
      }
    }

    computePosition();
    // capture 监听同时覆盖页面与侧栏内部滚动，sticky 侧栏在任意滚动位置都保持贴合
    window.addEventListener('scroll', computePosition, true);
    window.addEventListener('resize', computePosition);
    return () => {
      window.removeEventListener('scroll', computePosition, true);
      window.removeEventListener('resize', computePosition);
    };
  }, [stepKey]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onDismiss();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onDismiss]);

  const copy = ONBOARDING_STEP_COPY[stepKey];
  if (!pos) return null;

  return (
    <div
      className="sidebar-coachmark"
      role="status"
      aria-live="polite"
      style={{ position: 'fixed', top: pos.top, left: pos.left }}
    >
      <p className="sidebar-coachmark-title">新手引导 · {copy.mission}</p>
      <p className="sidebar-coachmark-text">
        <b>做什么：</b>
        {copy.action}
      </p>
      <p className="sidebar-coachmark-text">
        <b>为什么：</b>
        {copy.outcome}
      </p>
      <div className="sidebar-coachmark-actions">
        <button type="button" className="sidebar-coachmark-close" onClick={onDismiss}>
          知道了
        </button>
      </div>
    </div>
  );
}
