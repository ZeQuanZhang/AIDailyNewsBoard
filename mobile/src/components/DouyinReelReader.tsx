/**
 * 抖音式全屏信封刷报引擎组件（默认纯未读队列 + 任意位置秒划切换 + 一键回顶 + 轻点飞出展开）。
 *
 * 1. 手指在屏幕任意位置上下轻滑即可在首帧由 DOM Ref 驱动三屏 GPU 舞台（prev / current / next）1:1 跟手切封。
 * 2. 首封以外在右侧栏动态提供「↑ 顶部」按钮，一键瞬回第 1 封。
 * 3. 当未读信封全部读完时提供干净的阅毕完成卡，支持一键切看已读列表或返回精选全刊。
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type {
  CompiledStory,
  NewspaperEdition,
  OrderedStoryItem,
  ReadStatusFilter,
  SourceRef,
} from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import { EnvelopeCardSlide } from './EnvelopeCardSlide';
import { ReelActionRail } from './ReelActionRail';

interface DouyinReelReaderProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  channelLabel: string;
  isAllChannel: boolean;
  readFilter: ReadStatusFilter;
  oppositeCount: number;
  isLetterOpen: boolean;
  readSet: Set<string>;
  clippingKeys: Set<string>;
  onChangeIndex: (nextIndex: number) => void;
  onOpenLetter: () => void;
  onOpenToc: () => void;
  onToggleReadFilter: () => void;
  onResetChannelAll: () => void;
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
 * 渲染抖音式 120fps 纯未读/已读信封刷报舞台与右侧大拇指操作列。
 */
export function DouyinReelReader({
  edition,
  items,
  activeIndex,
  channelLabel,
  isAllChannel,
  readFilter,
  oppositeCount,
  isLetterOpen,
  readSet,
  clippingKeys,
  onChangeIndex,
  onOpenLetter,
  onOpenToc,
  onToggleReadFilter,
  onResetChannelAll,
  onToggleClipping,
  onCopyMarkdown,
  onOpenSources,
  onOpenTimeline,
  onShowToast,
}: DouyinReelReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex] || null;
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;
  const nextAfterNext = safeIndex < items.length - 2 ? items[safeIndex + 2] : null;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const animatingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const glideTimerRef = useRef<number | undefined>(undefined);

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
  }, [safeIndex, edition.id, channelLabel, readFilter, items.length]);

  useEffect(() => {
    return () => {
      if (glideTimerRef.current !== undefined) {
        window.clearTimeout(glideTimerRef.current);
      }
    };
  }, []);

  /**
   * 触发 220ms GPU 滑屏切到上一封或下一封。
   */
  const smoothGlideTo = useCallback(
    (delta: 1 | -1) => {
      const stage = stageRef.current;
      if (!stage || animatingRef.current) return;
      if (delta === 1 && !nextItem) {
        onShowToast(`已至「${channelLabel}」最后一封`);
        return;
      }
      if (delta === -1 && !prevItem) {
        onShowToast('已是当前队列第 1 封');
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
    [channelLabel, nextItem, onChangeIndex, onShowToast, prevItem, safeIndex]
  );

  /**
   * 一键回到当前队列第 1 封顶部。
   */
  const handleBackToTop = useCallback(() => {
    if (safeIndex === 0) return;
    void triggerLightHaptic();
    onChangeIndex(0);
    onShowToast('已回到第 1 封');
  }, [onChangeIndex, onShowToast, safeIndex]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || isLetterOpen || !current) return;

    let state: SwipeState = 'idle';
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastOffset = 0;

    /**
     * 记录落指坐标并重置滑动状态。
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
     * 首帧捕获垂直刷封位移并直接 1:1 驱动 GPU 舞台。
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
     * 离手结算切封或柔和回弹。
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
  }, [current, isLetterOpen, nextItem, prevItem, smoothGlideTo]);

  /**
   * 仅当纯点击时触发信封拆封飞出全文。
   */
  const handleSafeOpenLetter = useCallback(() => {
    if (suppressClickRef.current || animatingRef.current) return;
    void triggerLightHaptic();
    onOpenLetter();
  }, [onOpenLetter]);

  if (!current) {
    return (
      <div
        data-testid="empty-envelope-state"
        className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center bg-[var(--bg-paper)]"
      >
        <div className="w-8 h-8 rounded-full bg-[var(--accent-red-soft)] text-[var(--accent-red)] flex items-center justify-center mb-3">
          <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 fill-current" aria-hidden="true">
            <path d="M8 1.2 L9.5 6.5 L14.8 8 L9.5 9.5 L8 14.8 L6.5 9.5 L1.2 8 L6.5 6.5 Z" />
          </svg>
        </div>
        <p className="newspaper-serif text-lg font-bold text-[var(--text-ink)]">
          {readFilter === 'unread'
            ? `「${channelLabel}」未读情报已全部阅毕`
            : `「${channelLabel}」暂无已读信封`}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1.5 max-w-xs leading-relaxed">
          {readFilter === 'unread'
            ? '已读完的信封已自动归入已读队列，不再干扰未读视野。'
            : '在未读流中轻点任意信封拆封阅读后，会自动归档至此。'}
        </p>
        <div className="mt-5 flex items-center gap-2.5">
          {oppositeCount > 0 && (
            <button
              type="button"
              onClick={onToggleReadFilter}
              className="min-h-[38px] px-4 bg-[var(--accent-red)] text-white text-xs font-bold"
            >
              {readFilter === 'unread'
                ? `查看已读信封 (${oppositeCount})`
                : `返回未读信封 (${oppositeCount})`}
            </button>
          )}
          {!isAllChannel && (
            <button
              type="button"
              onClick={onResetChannelAll}
              className="min-h-[38px] px-4 border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-ink)]"
            >
              返回精选全刊
            </button>
          )}
        </div>
      </div>
    );
  }

  const { story } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const headerBadge = `${channelLabel}·${readFilter === 'unread' ? '未读' : '已读'}`;

  return (
    <div
      ref={viewportRef}
      data-testid="reel-viewport"
      className={`flex-1 min-h-0 relative overflow-hidden bg-[var(--bg-paper)] transition-[transform,opacity] duration-300 ${
        isLetterOpen ? 'scale-[0.94] opacity-40 pointer-events-none' : 'scale-100 opacity-100'
      }`}
    >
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
              channelLabel={headerBadge}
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
            channelLabel={headerBadge}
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
              channelLabel={headerBadge}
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
        onBackToTop={handleBackToTop}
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
