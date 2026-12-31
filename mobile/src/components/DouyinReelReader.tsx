/**
 * 抖音式全屏信封刷报引擎组件（任意位置秒划切换 + 轻点信封飞出展开）。
 *
 * 相比长文内滚方案，本引擎将默认刷报层锁定为无内滚的「信封封面流」：
 * 1. 手指在屏幕任意位置上下轻滑即可在首帧由 DOM Ref 驱动三屏 GPU 舞台（prev / current / next）1:1 跟手切封，
 *    不想看的新闻 0.2 秒直接划过，彻底省去滑到文末的冗长操作。
 * 2. 严格区分点击（位移 <10px 拆封飞出全文）与滑动（位移 >=48px 或轻甩 >=0.26px/ms 切下一封），绝不误触拆封。
 * 3. 拆封态背景舞台柔和微缩暗化，营造信纸从信封飞出展开的实体景深。
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { CompiledStory, NewspaperEdition, OrderedStoryItem, SourceRef } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import { EnvelopeCardSlide } from './EnvelopeCardSlide';
import { ReelActionRail } from './ReelActionRail';

interface DouyinReelReaderProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  channelLabel: string;
  isLetterOpen: boolean;
  readSet: Set<string>;
  clippingKeys: Set<string>;
  onChangeIndex: (nextIndex: number) => void;
  onOpenLetter: () => void;
  onOpenToc: () => void;
  onToggleClipping: (story: CompiledStory) => void;
  onCopyMarkdown: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
  onShowToast: (msg: string) => void;
}

type SwipeState = 'idle' | 'vertical' | 'horizontal';

const GLIDE_DURATION_MS = 220;
const GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * 渲染抖音式 120fps 任意位置秒划信封刷报舞台与右侧大拇指操作列。
 */
export function DouyinReelReader({
  edition,
  items,
  activeIndex,
  channelLabel,
  isLetterOpen,
  readSet,
  clippingKeys,
  onChangeIndex,
  onOpenLetter,
  onOpenToc,
  onToggleClipping,
  onCopyMarkdown,
  onOpenSources,
  onOpenTimeline,
  onShowToast,
}: DouyinReelReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;
  const nextAfterNext = safeIndex < items.length - 2 ? items[safeIndex + 2] : null;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const animatingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const glideTimerRef = useRef<number | undefined>(undefined);

  // 切封绘制前同步归零 GPU 位移，实现零闪烁衔接
  useLayoutEffect(() => {
    if (glideTimerRef.current !== undefined) {
      window.clearTimeout(glideTimerRef.current);
      glideTimerRef.current = undefined;
    }
    animatingRef.current = false;
    const stage = stageRef.current;
    if (stage) {
      stage.style.transition = 'none';
      stage.style.transform = 'translate3d(0, 0, 0)';
    }
  }, [safeIndex, edition.id, channelLabel]);

  useEffect(() => {
    return () => {
      if (glideTimerRef.current !== undefined) {
        window.clearTimeout(glideTimerRef.current);
      }
    };
  }, []);

  /**
   * 触发 220ms GPU 滑屏切到上一封或下一封（供任意位置手势与右侧 ↓ 按钮复用）。
   */
  const smoothGlideTo = useCallback(
    (delta: 1 | -1) => {
      const stage = stageRef.current;
      if (!stage || animatingRef.current) return;
      if (delta === 1 && !nextItem) {
        onShowToast(`已浏览完「${channelLabel}」全部 ${items.length} 封情报`);
        return;
      }
      if (delta === -1 && !prevItem) {
        onShowToast('已是当前频道第 1 封头条情报');
        return;
      }

      animatingRef.current = true;
      void triggerLightHaptic();
      stage.style.transition = `transform ${GLIDE_DURATION_MS}ms ${GLIDE_EASING}`;
      stage.style.transform =
        delta === 1 ? 'translate3d(0, -100%, 0)' : 'translate3d(0, 100%, 0)';

      glideTimerRef.current = window.setTimeout(() => {
        glideTimerRef.current = undefined;
        onChangeIndex(safeIndex + delta);
      }, GLIDE_DURATION_MS + 10);
    },
    [channelLabel, items.length, nextItem, onChangeIndex, onShowToast, prevItem, safeIndex]
  );

  // 全屏任意位置纯垂直刷封手势监听（无内部滚动冲突，首帧直接 1:1 跟手）
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || isLetterOpen) return;

    let state: SwipeState = 'idle';
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastOffset = 0;

    /**
     * 记录落指坐标并重置本次滑动判定状态。
     */
    function handleTouchStart(e: TouchEvent) {
      if (animatingRef.current || e.touches.length !== 1) return;
      const stage = stageRef.current;
      if (!stage) return;
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = performance.now();
      lastOffset = 0;
      state = 'idle';
      suppressClickRef.current = false;
      stage.style.transition = 'none';
    }

    /**
     * 首帧区分垂直刷封与水平偏移；垂直位移直接 1:1 驱动 GPU 舞台，边界采用柔和 0.25 阻尼。
     */
    function handleTouchMove(e: TouchEvent) {
      if (animatingRef.current || e.touches.length !== 1) return;
      const stage = stageRef.current;
      if (!stage) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (state === 'idle') {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8) {
          state = 'horizontal';
          return;
        }
        if (Math.abs(dy) >= 4) {
          state = 'vertical';
          suppressClickRef.current = true;
        } else {
          return;
        }
      }

      if (state !== 'vertical') return;
      if (e.cancelable) {
        e.preventDefault();
      }

      const vh = viewportRef.current?.clientHeight || 720;
      let offset = dy;
      if (dy < 0 && !nextItem) {
        offset = dy * 0.24;
      } else if (dy > 0 && !prevItem) {
        offset = dy * 0.24;
      }
      offset = Math.max(-vh, Math.min(vh, offset));
      lastOffset = offset;
      stage.style.transform = `translate3d(0, ${offset}px, 0)`;
    }

    /**
     * 离手按位移（>=48px）或轻甩速度（>=0.26px/ms）快速切封，否则柔和回弹归位。
     */
    function handleTouchEnd() {
      const stage = stageRef.current;
      if (!stage || state !== 'vertical') {
        state = 'idle';
        return;
      }
      state = 'idle';

      const elapsed = Math.max(1, performance.now() - startTime);
      const dist = Math.abs(lastOffset);
      const velocity = dist / elapsed;
      const canNext = lastOffset < 0 && Boolean(nextItem);
      const canPrev = lastOffset > 0 && Boolean(prevItem);
      const shouldSwitch =
        (canNext || canPrev) && (dist >= 48 || (dist >= 20 && velocity >= 0.26));

      if (shouldSwitch) {
        smoothGlideTo(lastOffset < 0 ? 1 : -1);
      } else {
        stage.style.transition = `transform 180ms ${GLIDE_EASING}`;
        stage.style.transform = 'translate3d(0, 0, 0)';
      }

      // 延迟释放防误触锁，避免滑动结束瞬间误触发信封点击拆封
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 90);
    }

    viewport.addEventListener('touchstart', handleTouchStart, { passive: true });
    viewport.addEventListener('touchmove', handleTouchMove, { passive: false });
    viewport.addEventListener('touchend', handleTouchEnd, { passive: true });
    viewport.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    return () => {
      viewport.removeEventListener('touchstart', handleTouchStart);
      viewport.removeEventListener('touchmove', handleTouchMove);
      viewport.removeEventListener('touchend', handleTouchEnd);
      viewport.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [isLetterOpen, nextItem, prevItem, smoothGlideTo]);

  /**
   * 仅当用户纯点击（非刚结束滑动手势）时触发信封拆封飞出全文。
   */
  const handleSafeOpenLetter = useCallback(() => {
    if (suppressClickRef.current || animatingRef.current) return;
    void triggerLightHaptic();
    onOpenLetter();
  }, [onOpenLetter]);

  if (!current) return null;

  const { story } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);

  return (
    <div
      ref={viewportRef}
      data-testid="reel-viewport"
      className={`flex-1 min-h-0 relative overflow-hidden bg-[var(--bg-paper)] transition-[transform,opacity] duration-300 ${
        isLetterOpen ? 'scale-[0.94] opacity-40 pointer-events-none' : 'scale-100 opacity-100'
      }`}
    >
      {/* 三屏 GPU 信封舞台：上一封(-100%) / 当前封(0%) / 下一封(+100%) */}
      <div
        ref={stageRef}
        data-testid="reel-stage"
        className="reel-stage relative h-full w-full"
      >
        {prevItem && (
          <section className="absolute inset-x-0 top-0 h-full -translate-y-full pointer-events-none">
            <EnvelopeCardSlide
              edition={edition}
              item={prevItem}
              nextItem={current}
              total={total}
              channelLabel={channelLabel}
              isOpened={readSet.has(`${edition.id}:${prevItem.story.id}`)}
            />
          </section>
        )}

        <section className="relative h-full w-full">
          <EnvelopeCardSlide
            edition={edition}
            item={current}
            nextItem={nextItem}
            total={total}
            channelLabel={channelLabel}
            isOpened={readSet.has(`${edition.id}:${story.id}`)}
            interactive
            onOpenEnvelope={handleSafeOpenLetter}
          />
        </section>

        {nextItem && (
          <section className="absolute inset-x-0 top-full h-full pointer-events-none">
            <EnvelopeCardSlide
              edition={edition}
              item={nextItem}
              nextItem={nextAfterNext}
              total={total}
              channelLabel={channelLabel}
              isOpened={readSet.has(`${edition.id}:${nextItem.story.id}`)}
            />
          </section>
        )}
      </div>

      <ReelActionRail
        story={story}
        currentIndex={safeIndex}
        totalCount={total}
        isClipped={isClipped}
        hasNext={Boolean(nextItem)}
        onToggleClipping={onToggleClipping}
        onOpenSources={onOpenSources}
        onOpenTimeline={onOpenTimeline}
        onCopyMarkdown={onCopyMarkdown}
        onOpenToc={onOpenToc}
        onSkipNext={() => smoothGlideTo(1)}
      />
    </div>
  );
}
