/**
 * 抖音式「一屏一篇 · 上滑划到底再上滑丝滑切下一篇」全屏刷报核心引擎组件。
 *
 * 交互物理细节：
 * 1. 单篇报道占满整个阅读画布，篇内原生 60/120fps 顺滑纵向滚动阅读多段正文与三线表。
 * 2. 当滚动到达篇尾继续向上滑动时，整张画面跟随手指产生柔和阻尼位移并浮现下一篇预告；
 *    越过 56px 阈值触发轻触觉微振，松手以平滑弹性曲线上滑切入下一篇（篇首下拉同理回看上一篇）。
 * 3. 右侧预留 56px 专属留白槽承载抖音风格竖排大拇指操作列（剪报 / 源引 / 脉络 / 复制 / 目录 / ↓ 秒跳下一篇），
 *    正文与图表永不被图标遮挡；同时支持左滑/点 ↓ 对不感兴趣的长文一键秒跳。
 */

import { useEffect, useRef, useState } from 'react';
import type {
  CompiledStory,
  NewspaperEdition,
  OrderedStoryItem,
  SourceRef,
} from '../types';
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

const PULL_SWITCH_THRESHOLD = 56;

/**
 * 判断触摸起点是否位于需要横向滚动的三线表或宽幅图表内部。
 */
function isInsideWideVisual(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('.three-line-wrap, .editorial-chart'));
}

/**
 * 对越界拉动距离施加柔和物理阻尼曲线，还原原生弹性拉动质感。
 */
function applyRubberDamping(rawPx: number): number {
  const sign = rawPx < 0 ? -1 : 1;
  const abs = Math.abs(rawPx);
  return sign * Math.min(132, Math.pow(abs, 0.82) * 1.25);
}

/**
 * 渲染抖音式上下磁吸全屏刷报视图及右侧大拇指竖排极简操作列。
 */
export function DouyinReelReader({
  edition,
  items,
  activeIndex,
  clippingKeys,
  onChangeIndex,
  onRefreshLatest,
  onOpenToc,
  onToggleClipping,
  onCopyMarkdown,
  onOpenSources,
  onOpenTimeline,
  onOpenLightbox,
  onShowToast,
}: DouyinReelReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [pullY, setPullY] = useState(0);
  const [slidePhase, setSlidePhase] = useState<'idle' | 'exit-up' | 'exit-down' | 'enter-from-bottom' | 'enter-from-top'>('idle');
  const thresholdCrossedRef = useRef(false);

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    inVisual: boolean;
    pullMode: 'none' | 'next' | 'prev';
    pullAnchorY: number;
  } | null>(null);

  // 每次切换到新篇目时将滚动位置归零并执行丝滑入场过渡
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

  if (!current) return null;

  const { story, serial } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isWeekend =
    edition.window_label.includes('周五') || edition.window_label.includes('周末');

  /**
   * 以顺滑纵向飞出/飞入动画切换到上一篇或下一篇报道。
   */
  function glideToStory(delta: 1 | -1) {
    const target = safeIndex + delta;
    if (target < 0) {
      onShowToast('已是本期第 1 篇头版报道');
      setPullY(0);
      return;
    }
    if (target >= total) {
      onShowToast(`已读完本期全部 ${total} 篇深度报道`);
      setPullY(0);
      return;
    }
    void triggerLightHaptic();
    setPullY(0);
    setSlidePhase(delta === 1 ? 'exit-up' : 'exit-down');
    window.setTimeout(() => {
      setSlidePhase(delta === 1 ? 'enter-from-bottom' : 'enter-from-top');
      onChangeIndex(target);
    }, 180);
  }

  /**
   * 触屏起点记录：捕获起始坐标、时间及是否处于宽表格内部。
   */
  function handleTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    if (!t) return;
    thresholdCrossedRef.current = false;
    gestureRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      inVisual: isInsideWideVisual(e.target),
      pullMode: 'none',
      pullAnchorY: t.clientY,
    };
  }

  /**
   * 触屏滑动中：检测是否在篇尾继续上滑或在篇首继续下拉，实时驱动阻尼位移与阈值微振。
   */
  function handleTouchMove(e: React.TouchEvent) {
    const g = gestureRef.current;
    const scroller = scrollerRef.current;
    const t = e.touches[0];
    if (!g || !scroller || !t) return;

    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    if (g.pullMode === 'none' && Math.abs(dx) > Math.abs(dy) * 1.2) {
      return;
    }

    const atTop = scroller.scrollTop <= 2;
    const atBottom =
      scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;

    if (g.pullMode === 'none') {
      if (atBottom && dy < -8) {
        g.pullMode = 'next';
        g.pullAnchorY = t.clientY;
      } else if (atTop && dy > 8) {
        g.pullMode = 'prev';
        g.pullAnchorY = t.clientY;
      } else {
        return;
      }
    }

    const rawDelta = t.clientY - g.pullAnchorY;
    if (g.pullMode === 'next' && rawDelta < 0) {
      const damped = applyRubberDamping(rawDelta);
      setPullY(damped);
      if (Math.abs(damped) >= PULL_SWITCH_THRESHOLD && !thresholdCrossedRef.current) {
        thresholdCrossedRef.current = true;
        void triggerLightHaptic();
      } else if (Math.abs(damped) < PULL_SWITCH_THRESHOLD) {
        thresholdCrossedRef.current = false;
      }
    } else if (g.pullMode === 'prev' && rawDelta > 0) {
      const damped = applyRubberDamping(rawDelta);
      setPullY(damped);
      if (damped >= PULL_SWITCH_THRESHOLD && !thresholdCrossedRef.current) {
        thresholdCrossedRef.current = true;
        void triggerLightHaptic();
      } else if (damped < PULL_SWITCH_THRESHOLD) {
        thresholdCrossedRef.current = false;
      }
    } else {
      g.pullMode = 'none';
      setPullY(0);
    }
  }

  /**
   * 触屏松手判定：越过阻尼阈值则平滑滑切上下篇，未越过则回弹；同步识别左滑秒跳长文。
   */
  function handleTouchEnd(e: React.TouchEvent) {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g) return;

    if (g.pullMode === 'next') {
      if (Math.abs(pullY) >= PULL_SWITCH_THRESHOLD) {
        glideToStory(1);
      } else {
        setPullY(0);
      }
      return;
    }

    if (g.pullMode === 'prev') {
      if (pullY >= PULL_SWITCH_THRESHOLD) {
        if (safeIndex === 0) {
          setPullY(0);
          onRefreshLatest();
          onShowToast('正在同步最新一期早晚报...');
        } else {
          glideToStory(-1);
        }
      } else {
        setPullY(0);
      }
      return;
    }

    // 非越界拉动时支持左滑跳过长文直切下一篇、右滑回上一篇（避开三线表内部横滑）
    const t = e.changedTouches[0];
    if (!t || g.inVisual) return;
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;
    if (Math.abs(dx) >= 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      glideToStory(dx < 0 ? 1 : -1);
    }
  }

  /**
   * 计算当前报道画布的位移动画样式（包含跟手阻尼位移与切篇滑入/滑出状态）。
   */
  function getStageTransformStyle(): React.CSSProperties {
    const glideOut = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease-out';
    if (slidePhase === 'exit-up') {
      return { transform: 'translate3d(0, -100%, 0)', opacity: 0.35, transition: glideOut };
    }
    if (slidePhase === 'exit-down') {
      return { transform: 'translate3d(0, 100%, 0)', opacity: 0.35, transition: glideOut };
    }
    if (slidePhase === 'enter-from-bottom') {
      return { transform: 'translate3d(0, 26%, 0)', opacity: 0.4, transition: 'none' };
    }
    if (slidePhase === 'enter-from-top') {
      return { transform: 'translate3d(0, -26%, 0)', opacity: 0.4, transition: 'none' };
    }
    if (pullY !== 0) {
      return { transform: `translate3d(0, ${pullY}px, 0)`, transition: 'none' };
    }
    return {
      transform: 'translate3d(0, 0, 0)',
      opacity: 1,
      transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out',
    };
  }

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

      {/* 单篇报道可滚动主画布（右侧统一预留 56px 专属安全槽给竖排操作列，绝不挡字） */}
      <div
        ref={scrollerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={getStageTransformStyle()}
        className="h-full overflow-y-auto overscroll-y-contain relative z-10 bg-[var(--bg-paper)]"
      >
        <article className="max-w-2xl mx-auto pl-4 pr-[58px] pt-4 pb-10 min-h-full flex flex-col justify-between">
          <div>
            {/* 顶部刊期与板块编号眉标（单行永不断字） */}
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

            {/* 主标题 */}
            <h1 className="newspaper-serif story-lead-copy font-bold text-[var(--text-ink)] mt-2.5">
              {story.headline}
            </h1>

            {/* 完整深度正文段落与全宽矢量图表/三线表 */}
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

          {/* 篇尾自然衔接引导区（滑到底清晰预告下一篇，点击或继续上滑皆可丝滑切换） */}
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
