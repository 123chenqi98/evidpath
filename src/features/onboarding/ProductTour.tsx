// S22 交互式产品漫游：全屏 fixed 遮罩 + 锚点聚光高亮 + 气泡分步卡。
// 定位范式对齐 S10 旧锚点浮层：getBoundingClientRect + useLayoutEffect + scroll(capture)/resize 重算；
// fixed 浮层不占文档流，出现/消失对页面 scrollY 零影响。漫游只做聚光、讲解与真实 Tab 切换，不代劳任何业务动作。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TabKey } from '@/app/navConfig';
import { dismissTour, setTourStep, useOnboardingSnapshot } from './onboardingStore';
import { TOUR_LENGTH, TOUR_STEPS, isLastTourStep, tourStepAt } from './tourModel';

/** 与 global.css 的窄屏断点保持一致 */
const NARROW_BREAKPOINT = 960;
const VIEWPORT_GAP = 12;
const CARD_WIDTH = 360;
/** 聚光圈与锚点矩形的间距（4–6px 口径取 5px） */
const SPOT_PADDING = 5;

interface SpotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface TourGeometry {
  /** 锚点缺失时气泡降级居中，且不渲染聚光圈 */
  centered: boolean;
  spot: SpotRect | null;
  card: { top: number; left: number };
}

interface ProductTourProps {
  /** App 透传的既有 setTab：每步都切到真实页面，不做截图/假面板 */
  onNavigate: (tab: TabKey) => void;
}

export function ProductTour({ onNavigate }: ProductTourProps) {
  const snapshot = useOnboardingSnapshot();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [geometry, setGeometry] = useState<TourGeometry | null>(null);

  // 越界安全回退首步：tourStepAt 对非法索引返回 null
  const currentIndex = tourStepAt(snapshot.tourStepIndex) ? snapshot.tourStepIndex : 0;
  const step = TOUR_STEPS[currentIndex];

  // 真实 Tab 联动：索引变化即经 setTab 切到该步对应的真实页面
  useEffect(() => {
    onNavigate(step.tab);
  }, [step.tab, onNavigate]);

  // 锚点测量：范式对齐 S10 旧锚点浮层，capture scroll 同时覆盖页面与侧栏内部滚动
  useLayoutEffect(() => {
    function recompute() {
      const anchor = document.querySelector<HTMLElement>(`[data-tour-anchor="${step.anchor}"]`);
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const cardWidth = Math.min(CARD_WIDTH, viewportWidth - VIEWPORT_GAP * 2);
      const cardHeight = cardRef.current?.offsetHeight ?? 0;

      // 锚点暂时缺失（如分组折叠/窄屏滚动未渲染）：降级居中，不抛错
      if (!anchor) {
        setGeometry({ centered: true, spot: null, card: { top: 0, left: 0 } });
        return;
      }

      const rect = anchor.getBoundingClientRect();
      const spot: SpotRect = {
        top: rect.top - SPOT_PADDING,
        left: rect.left - SPOT_PADDING,
        width: rect.width + SPOT_PADDING * 2,
        height: rect.height + SPOT_PADDING * 2,
      };

      let top: number;
      let left: number;
      if (viewportWidth <= NARROW_BREAKPOINT) {
        // 窄屏：锚点下方展开，左右不超出视口；下方空间不足时翻到锚点上方
        left = Math.min(
          Math.max(VIEWPORT_GAP, rect.left),
          viewportWidth - cardWidth - VIEWPORT_GAP,
        );
        top = rect.bottom + 10;
        if (cardHeight > 0 && top + cardHeight > viewportHeight - VIEWPORT_GAP) {
          top = Math.max(VIEWPORT_GAP, rect.top - cardHeight - 10);
        }
      } else {
        // 桌面：优先锚点右侧，其次左侧，两侧都不够时落到下方
        left = rect.right + 12;
        if (left + cardWidth > viewportWidth - VIEWPORT_GAP) {
          left = rect.left - 12 - cardWidth;
        }
        if (left < VIEWPORT_GAP) {
          left = Math.min(
            Math.max(VIEWPORT_GAP, rect.left),
            viewportWidth - cardWidth - VIEWPORT_GAP,
          );
          top = rect.bottom + 12;
        } else {
          top = rect.top;
        }
        if (cardHeight > 0) {
          top = Math.min(
            Math.max(VIEWPORT_GAP, top),
            viewportHeight - cardHeight - VIEWPORT_GAP,
          );
        }
      }

      setGeometry({ centered: false, spot, card: { top, left } });
    }

    recompute();
    window.addEventListener('scroll', recompute, true);
    window.addEventListener('resize', recompute);
    return () => {
      window.removeEventListener('scroll', recompute, true);
      window.removeEventListener('resize', recompute);
    };
  }, [step.anchor]);

  // ESC 等同跳过/完成：dismissTour 写 seen 后不再自动弹出
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') dismissTour();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!snapshot.active) return null;

  const isLast = isLastTourStep(currentIndex);

  return (
    <div className="product-tour-overlay">
      {geometry?.spot ? (
        <span
          className="product-tour-spotlight"
          aria-hidden="true"
          style={{
            top: geometry.spot.top,
            left: geometry.spot.left,
            width: geometry.spot.width,
            height: geometry.spot.height,
          }}
        />
      ) : (
        // 锚点缺失降级：独立全屏 scrim 保持压暗一致性
        <div className="product-tour-scrim" aria-hidden="true" />
      )}

      <div
        ref={cardRef}
        className={[
          'product-tour-card',
          geometry?.centered ? 'product-tour-card-centered' : '',
        ]
          .join(' ')
          .trim()}
        role="dialog"
        aria-modal="true"
        aria-live="polite"
        aria-label={`产品漫游第 ${currentIndex + 1} 步，共 ${TOUR_LENGTH} 步`}
        style={
          geometry && !geometry.centered
            ? { top: geometry.card.top, left: geometry.card.left }
            : undefined
        }
      >
        <p className="product-tour-step">
          第 {currentIndex + 1} 步 / 共 {TOUR_LENGTH} 步
        </p>
        <h3 className="product-tour-title">{step.title}</h3>
        <p className="product-tour-desc">{step.desc}</p>
        <div className="product-tour-actions">
          <button type="button" className="product-tour-skip" onClick={dismissTour}>
            跳过
          </button>
          <div className="product-tour-nav">
            <button
              type="button"
              className="product-tour-prev"
              disabled={currentIndex === 0}
              onClick={() => setTourStep(currentIndex - 1)}
            >
              上一步
            </button>
            {isLast ? (
              <button type="button" className="product-tour-next" onClick={dismissTour}>
                完成
              </button>
            ) : (
              <button
                type="button"
                className="product-tour-next"
                onClick={() => setTourStep(currentIndex + 1)}
              >
                下一步
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
