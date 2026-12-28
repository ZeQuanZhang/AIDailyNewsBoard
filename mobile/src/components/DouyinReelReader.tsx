/**
 * 抖音式「一屏一篇 · 上滑划到底再上滑丝滑切下一篇」全屏刷报核心引擎组件。
 *
 * 针对 Android 12+ WebView 原生弹性拉伸劫持做了专项触控接管：
 * 1. 直接向滚动容器注册原生非被动（{ passive: false }）touchstart / touchmove / touchend / touchcancel 监听器。
 * 2. 当在篇尾继续上滑（或在篇首继续下拉，以及短文一屏内直接上滑）时立即调用 preventDefault() 接管触控流，
 *    画布 1:1 柔和跟手位移，拉过 36px 阈值或快速轻拂（>=26px 且 <320ms）即以弹性曲线丝滑切入下一篇。
 * 3. 右侧预留 56px 专属安全留白槽挂载 ReelActionRail，同时支持左滑秒跳长文。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompiledStory, NewspaperEdition, OrderedStoryItem, SourceRef } from '../types';
import { DIMENSION_META, cleanStoryDateline } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import { ExpandIcon } from './Icons';
import { ReelActionRail } from './ReelActionRail';
import { EditionColophonFooter } from './EditionFooter';

interface DouyinReelReaderProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  clippingKeys: Set<string>;
  onChangeIndex: (nextIndex: number) => void;
  onRefreshLatest: () => void;
  onOpenToc: () => void;
  onToggleClipping: (story: CompiledStory) => void;
  onCopyMarkdown: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
  onOpenLightbox: (headline: string, visualHtml: string) => void;
  onShowToast: (msg: string) => void;
}

const PULL_SWITCH_THRESHOLD = 36;
const QUICK_FLICK_RAW_PX = 26;
const QUICK_FLICK_MAX_MS = 320;
type SlidePhase = 'idle' | 'exit-up' | 'exit-down' | 'enter-from-bottom' | 'enter-from-top';

/**
 * 判断触摸起点是否位于需要横向滚动的三线表或宽幅图表内部。
 */
function isInsideWideVisual(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('.three-line-wrap, .editorial-chart'));
}

/**
 * 根据滑入/滑出阶段与当前阻尼位移计算画布 transform 动画样式。
 */
function buildStageTransform(slidePhase: SlidePhase, pullY: number): React.CSSProperties {
  const glideOut = 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease-out';
  if (slidePhase === 'exit-up') return { transform: 'translate3d(0, -100%, 0)', opacity: 0.35, transition: glideOut };
  if (slidePhase === 'exit-down') return { transform: 'translate3d(0, 100%, 0)', opacity: 0.35, transition: glideOut };
  if (slidePhase === 'enter-from-bottom') return { transform: 'translate3d(0, 24%, 0)', opacity: 0.4, transition: 'none' };
  if (slidePhase === 'enter-from-top') return { transform: 'translate3d(0, -24%, 0)', opacity: 0.4, transition: 'none' };
  if (pullY !== 0) return { transform: `translate3d(0, ${pullY}px, 0)`, transition: 'none' };
  return {
    transform: 'translate3d(0, 0, 0)',
    opacity: 1,
    transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
  };
}

/**
 * 渲染抖音式上下磁吸全屏刷报视图及右侧大拇指竖排极简操作列。
 */
export function DouyinReelReader({
  edition, items, activeIndex, clippingKeys, onChangeIndex, onRefreshLatest, onOpenToc,
  onToggleClipping, onCopyMarkdown, onOpenSources, onOpenTimeline, onOpenLightbox, onShowToast,
}: DouyinReelReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [pullY, setPullY] = useState(0);
  const pullYRef = useRef(0);
  const [slidePhase, setSlidePhase] = useState<SlidePhase>('idle');

  const safeIndexRef = useRef(safeIndex);
  safeIndexRef.current = safeIndex;
  const totalRef = useRef(items.length);
  totalRef.current = items.length;

  /**
   * 同步更新画布越界拉动偏移量（同时维护 Ref 与 React 渲染状态，杜绝松手读取旧值）。
   */
  const updatePullY = useCallback((nextVal: number) => {
    pullYRef.current = nextVal;
    setPullY(nextVal);
  }, []);

  /**
   * 以顺滑纵向飞出/飞入弹性动画切换到上一篇或下一篇报道。
   */
  const glideToStory = useCallback(
    (delta: 1 | -1) => {
      const idx = safeIndexRef.current;
      const tot = totalRef.current;
      const target = idx + delta;
      if (target < 0) {
        onShowToast('已是本期第 1 篇头版报道');
        updatePullY(0);
        return;
      }
      if (target >= tot) {
        onShowToast(`已读完本期全部 ${tot} 篇深度报道`);
        updatePullY(0);
        return;
      }
      void triggerLightHaptic();
      updatePullY(0);
      setSlidePhase(delta === 1 ? 'exit-up' : 'exit-down');
      window.setTimeout(() => {
        setSlidePhase(delta === 1 ? 'enter-from-bottom' : 'enter-from-top');
        onChangeIndex(target);
      }, 170);
    },
    [onChangeIndex, onShowToast, updatePullY]
  );

  // 每次切换到新篇目时将滚动条归零并执行丝滑入场过渡
  useEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
    }
    if (slidePhase === 'enter-from-bottom' || slidePhase === 'enter-from-top') {
      const raf = window.requestAnimationFrame(() => {
        setSlidePhase('idle');
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [safeIndex, edition.id, slidePhase]);

  // 注册原生非被动（passive: false）触控监听器，彻底屏蔽安卓 WebView 原生拉伸劫持
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    let startX = 0, startY = 0, startTime = 0, pullAnchorY = 0, rawPullPx = 0;
    let inVisual = false, hapticFired = false;
    let pullMode: 'none' | 'next' | 'prev' = 'none';

    /**
     * 记录手指触屏起点及是否已位于文章顶部或底部边界。
     */
    function onStart(e: TouchEvent) {
      const t = e.touches[0];
      if (!t || !el) return;
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
      inVisual = isInsideWideVisual(e.target);
      pullMode = 'none';
      pullAnchorY = t.clientY;
      rawPullPx = 0;
      hapticFired = false;
    }

    /**
     * 监听手指滑动：越过篇尾或篇首边界时主动 preventDefault 接管触控流并驱动 1:1 跟手阻尼。
     */
    function onMove(e: TouchEvent) {
      const t = e.touches[0];
      if (!t || !el) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;

      if (pullMode === 'none') {
        if (Math.abs(dx) > Math.abs(dy) * 1.2) return;
        const atTop = el.scrollTop <= 6;
        const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 16;
        if (atBottom && dy < -5) {
          pullMode = 'next';
          pullAnchorY = t.clientY;
        } else if (atTop && dy > 5) {
          pullMode = 'prev';
          pullAnchorY = t.clientY;
        } else {
          return;
        }
      }

      const rawDelta = t.clientY - pullAnchorY;
      if (pullMode === 'next' && rawDelta < 0) {
        if (e.cancelable) e.preventDefault();
        rawPullPx = rawDelta;
        const damped = Math.max(-120, rawDelta * 0.58);
        updatePullY(damped);
        if (Math.abs(damped) >= PULL_SWITCH_THRESHOLD && !hapticFired) {
          hapticFired = true;
          void triggerLightHaptic();
        } else if (Math.abs(damped) < PULL_SWITCH_THRESHOLD) {
          hapticFired = false;
        }
      } else if (pullMode === 'prev' && rawDelta > 0) {
        if (e.cancelable) e.preventDefault();
        rawPullPx = rawDelta;
        const damped = Math.min(120, rawDelta * 0.58);
        updatePullY(damped);
        if (damped >= PULL_SWITCH_THRESHOLD && !hapticFired) {
          hapticFired = true;
          void triggerLightHaptic();
        } else if (damped < PULL_SWITCH_THRESHOLD) {
          hapticFired = false;
        }
      } else {
        pullMode = 'none';
        rawPullPx = 0;
        updatePullY(0);
      }
    }

    /**
     * 手指抬起或中断时结算切换：满足阻尼距离或快速轻拂速度即丝滑滑入目标篇目。
     */
    function onFinish(e: TouchEvent) {
      const elapsed = Date.now() - startTime;
      const curPull = pullYRef.current;

      if (pullMode === 'next') {
        const hitDist = Math.abs(curPull) >= PULL_SWITCH_THRESHOLD;
        const hitFlick = Math.abs(rawPullPx) >= QUICK_FLICK_RAW_PX && elapsed <= QUICK_FLICK_MAX_MS;
        pullMode = 'none';
        if (hitDist || hitFlick) {
          glideToStory(1);
        } else {
          updatePullY(0);
        }
        return;
      }

      if (pullMode === 'prev') {
        const hitDist = curPull >= PULL_SWITCH_THRESHOLD;
        const hitFlick = rawPullPx >= QUICK_FLICK_RAW_PX && elapsed <= QUICK_FLICK_MAX_MS;
        pullMode = 'none';
        if (hitDist || hitFlick) {
          if (safeIndexRef.current === 0) {
            updatePullY(0);
            onRefreshLatest();
            onShowToast('正在同步最新一期早晚报...');
          } else {
            glideToStory(-1);
          }
        } else {
          updatePullY(0);
        }
        return;
      }

      // 非越界拉动时支持左滑秒跳长文进入下一篇、右滑回上一篇
      const t = e.changedTouches[0];
      if (!t || inVisual) return;
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        glideToStory(dx < 0 ? 1 : -1);
      }
    }

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onFinish, { passive: true });
    el.addEventListener('touchcancel', onFinish, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onFinish);
      el.removeEventListener('touchcancel', onFinish);
    };
  }, [glideToStory, onRefreshLatest, onShowToast, updatePullY]);

  if (!current) return null;

  const { story, serial } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isWeekend =
    edition.window_label.includes('周五') || edition.window_label.includes('周末');

  const pullingNextReady = pullY <= -PULL_SWITCH_THRESHOLD;
  const pullingPrevReady = pullY >= PULL_SWITCH_THRESHOLD;
  const prevCurtainText = prevItem
    ? `${pullingPrevReady ? '↓ 松手回到上一篇' : '↓ 继续下拉回到上一篇'} · #${prevItem.serial}`
    : pullingPrevReady
      ? '↓ 松手刷新最新早晚报'
      : '↓ 下拉同步最新早晚报';
  const nextCurtainText = nextItem
    ? `${pullingNextReady ? '↑ 松手进入下一篇' : '↑ 继续上滑进入下一篇'} · #${nextItem.serial}`
    : '已抵达本期最后一篇';

  return (
    <div className="flex-1 min-h-0 relative overflow-hidden bg-[var(--bg-paper)]">
      {pullY > 6 && (
        <div className="absolute top-0 inset-x-0 z-0 px-5 py-3 text-center text-xs">
          <div className={`font-semibold ${pullingPrevReady ? 'text-[var(--accent-red)]' : 'text-[var(--text-muted)]'}`}>
            {prevCurtainText}
          </div>
          {prevItem && (
            <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{prevItem.story.headline}</div>
          )}
        </div>
      )}

      {pullY < -6 && (
        <div className="absolute bottom-2 inset-x-0 z-0 px-5 py-3 text-center text-xs">
          <div className={`font-semibold ${pullingNextReady ? 'text-[var(--accent-red)]' : 'text-[var(--text-muted)]'}`}>
            {nextCurtainText}
          </div>
          {nextItem && (
            <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{nextItem.story.headline}</div>
          )}
        </div>
      )}

      <div
        ref={scrollerRef}
        style={buildStageTransform(slidePhase, pullY)}
        className="reel-scroller h-full overflow-y-auto relative z-10 bg-[var(--bg-paper)]"
      >
        <article className="max-w-2xl mx-auto pl-4 pr-[58px] pt-4 pb-10 min-h-full flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">
                  #{serial}
                </span>
                <span className="font-semibold text-[var(--text-secondary)] shrink-0 whitespace-nowrap">
                  {DIMENSION_META[story.dimension].shortCn}
                </span>
                <span className="text-[var(--text-muted)] truncate">· {cleanDateline}</span>
              </div>

              {story.followup_tag && (
                <button
                  type="button"
                  onClick={() => onOpenTimeline(story)}
                  className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap shrink-0"
                >
                  {story.followup_tag}前情
                </button>
              )}
            </div>

            {safeIndex === 0 && (
              <div className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                《{edition.title}》{edition.issue_date}
                {isWeekend ? ' · 跨周末 62h 合刊' : ''} · 全刊 {total} 篇
              </div>
            )}

            <h1 className="newspaper-serif story-lead-copy font-bold text-[var(--text-ink)] mt-2.5">
              {story.headline}
            </h1>

            <div className="mt-4 space-y-3.5">
              {story.paragraphs.length > 0 && (
                <p className="story-body-copy">{story.paragraphs[0]}</p>
              )}

              {story.visual_html && (
                <div
                  onClick={() => onOpenLightbox(story.headline, story.visual_html)}
                  className="my-4 p-2.5 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] cursor-pointer"
                >
                  <div dangerouslySetInnerHTML={{ __html: story.visual_html }} />
                  <div className="mt-1.5 flex items-center justify-end gap-1 text-[11.5px] text-[var(--accent-red)] font-medium">
                    <ExpandIcon className="w-3.5 h-3.5" />
                    <span>轻点全屏宽幅检视</span>
                  </div>
                </div>
              )}

              {story.paragraphs.slice(1).map((para, pIdx) => (
                <p key={`${story.id}-p-${pIdx}`} className="story-body-copy">
                  {para}
                </p>
              ))}
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-[var(--border-hairline)] space-y-3">
            {story.sources.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenSources(story.headline, story.sources)}
                className="w-full text-left text-xs text-[var(--text-muted)] flex items-center justify-between gap-2 active:text-[var(--text-ink)]"
              >
                <span className="truncate">
                  信源：
                  {Array.from(new Set(story.sources.map((s) => s.source_name)))
                    .slice(0, 3)
                    .join(' · ')}
                </span>
                <span className="text-[var(--accent-red)] font-semibold shrink-0 whitespace-nowrap">
                  {story.sources.length} 处原文 →
                </span>
              </button>
            )}

            {nextItem ? (
              <button
                type="button"
                onClick={() => glideToStory(1)}
                className="w-full py-3 px-3 bg-[var(--bg-subtle)]/75 text-left space-y-0.5 active:bg-[var(--bg-subtle)]"
              >
                <div className="text-[11px] font-semibold text-[var(--accent-red)]">
                  ↑ 继续上滑进入下一篇 · #{nextItem.serial}（
                  {DIMENSION_META[nextItem.story.dimension].shortCn}）
                </div>
                <div className="newspaper-serif text-xs font-bold text-[var(--text-ink)] line-clamp-1">
                  {nextItem.story.headline}
                </div>
              </button>
            ) : (
              <EditionColophonFooter edition={edition} />
            )}
          </div>
        </article>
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
        onSkipNext={() => glideToStory(1)}
      />
    </div>
  );
}
