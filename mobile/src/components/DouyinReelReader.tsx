/**
 * 抖音式 120fps 三屏 GPU 跟手刷报引擎组件。
 *
 * 采用「单滚动层 + 三屏 GPU 硬件合成舞台（prev at -100% / current at 0% / next at +100%）」架构：
 * 1. 篇内正文保持原生 overscroll-behavior-y: contain，顺滑读到底部自然停稳，不会在阅读末尾误翻下篇。
 * 2. 抵达篇尾继续上滑或篇首继续下拉时，在首帧 touchmove 即刻无延迟接管，直接通过 DOM Ref 驱动
 *    translate3d 实现 1:1 零重渲染跟手拖拽，让真实上一篇/下一篇正文紧贴指尖升起。
 * 3. 松手按位移（>=56px）或轻甩速度（>=0.28px/ms）触发 220ms GPU 丝滑到位动画，动画结束于
 *    useLayoutEffect 绘制前静默切篇归位，实现零闪烁、零卡顿、双向连刷的原生抖音手感。
 */

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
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

type DragMode = 'idle' | 'native' | 'drag-next' | 'drag-prev';

const GLIDE_DURATION_MS = 220;
const GLIDE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * 渲染上一篇或下一篇像素对齐的真实首屏预览层，确保切篇归位瞬间实现零像素跳变。
 */
function renderStoryPreviewSlide(
  item: OrderedStoryItem,
  edition: NewspaperEdition,
  total: number
) {
  const { story, serial } = item;
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isWeekend =
    edition.window_label.includes('周五') || edition.window_label.includes('周末');

  return (
    <div className="h-full w-full overflow-hidden bg-[var(--bg-paper)]">
      <article className="max-w-2xl mx-auto pl-4 pr-[58px] pt-4 pb-10">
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
            <span className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap shrink-0">
              {story.followup_tag}前情
            </span>
          )}
        </div>

        {item.index === 0 && (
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
            <div className="my-4 p-2.5 bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
              <div dangerouslySetInnerHTML={{ __html: story.visual_html }} />
            </div>
          )}
          {story.paragraphs.slice(1, 3).map((para, idx) => (
            <p key={`preview-${story.id}-${idx}`} className="story-body-copy">
              {para}
            </p>
          ))}
        </div>
      </article>
    </div>
  );
}

/**
 * 渲染抖音式 120fps 三屏 GPU 刷报主视图与右侧大拇指竖排操作列。
 */
export function DouyinReelReader({
  edition, items, activeIndex, clippingKeys, onChangeIndex, onOpenToc,
  onToggleClipping, onCopyMarkdown, onOpenSources, onOpenTimeline, onOpenLightbox, onShowToast,
}: DouyinReelReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const animatingRef = useRef(false);
  const glideTimerRef = useRef<number | undefined>(undefined);

  // 切篇绘制前同步归零 GPU 位移与正文滚动位置，实现无缝零闪烁切篇
  useLayoutEffect(() => {
    if (glideTimerRef.current !== undefined) {
      window.clearTimeout(glideTimerRef.current);
      glideTimerRef.current = undefined;
    }
    animatingRef.current = false;
    const stage = stageRef.current;
    const inner = innerRef.current;
    if (stage) {
      stage.style.transition = 'none';
      stage.style.transform = 'translate3d(0, 0, 0)';
    }
    if (inner) {
      inner.scrollTop = 0;
    }
  }, [safeIndex, edition.id]);

  useEffect(() => {
    return () => {
      if (glideTimerRef.current !== undefined) {
        window.clearTimeout(glideTimerRef.current);
      }
    };
  }, []);

  /**
   * 执行 220ms GPU 滑屏切换至上一篇或下一篇（供手势松手、右下角 ↓ 按钮及篇尾引导卡片共用）。
   */
  const smoothGlideTo = useCallback(
    (delta: 1 | -1) => {
      const stage = stageRef.current;
      if (!stage || animatingRef.current) return;
      if (delta === 1 && !nextItem) {
        onShowToast(`已读完本期全部 ${items.length} 篇深度报道`);
        return;
      }
      if (delta === -1 && !prevItem) {
        onShowToast('已是本期第 1 篇头版报道');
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
    [items.length, nextItem, onChangeIndex, onShowToast, prevItem, safeIndex]
  );

  // 在原生非被动 touch 监听器中于首帧直接决策，彻底避免 Android WebView 合成器吞掉手势
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    let mode: DragMode = 'idle';
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastOffset = 0;
    let startedAtTop = false;
    let startedAtBottom = false;

    /**
     * 记录落指瞬间正文是否已处顶/底边界，作为首帧切篇接管依据。
     */
    function handleTouchStart(e: TouchEvent) {
      if (animatingRef.current || e.touches.length !== 1) return;
      const inner = innerRef.current;
      const stage = stageRef.current;
      if (!inner || !stage) return;

      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = performance.now();
      lastOffset = 0;
      mode = 'idle';

      const maxScroll = Math.max(0, inner.scrollHeight - inner.clientHeight);
      startedAtTop = inner.scrollTop <= 4;
      startedAtBottom = maxScroll <= 4 || inner.scrollTop >= maxScroll - 8;
      stage.style.transition = 'none';
    }

    /**
     * 首帧即决策方向：边界继续滑零死区直接 preventDefault 驱动 GPU 1:1 跟手，篇内阅读零干预。
     */
    function handleTouchMove(e: TouchEvent) {
      if (animatingRef.current || e.touches.length !== 1) return;
      const stage = stageRef.current;
      if (!stage) return;

      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (mode === 'idle') {
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) {
          mode = 'native';
          return;
        }
        if (dy < 0 && startedAtBottom && nextItem) {
          mode = 'drag-next';
        } else if (dy > 0 && startedAtTop && prevItem) {
          mode = 'drag-prev';
        } else if (Math.abs(dy) > 2) {
          mode = 'native';
          return;
        } else {
          return;
        }
      }

      if (mode === 'native') return;

      if (e.cancelable) {
        e.preventDefault();
      }
      const vh = viewportRef.current?.clientHeight || 720;
      const clamped =
        mode === 'drag-next'
          ? Math.max(-vh, Math.min(0, dy))
          : Math.min(vh, Math.max(0, dy));
      lastOffset = clamped;
      stage.style.transform = `translate3d(0, ${clamped}px, 0)`;
    }

    /**
     * 离手结算：达到位移或轻甩速度阈值即滑入邻篇，否则柔和回弹归位。
     */
    function handleTouchEnd() {
      const stage = stageRef.current;
      if (!stage || (mode !== 'drag-next' && mode !== 'drag-prev')) {
        mode = 'idle';
        return;
      }

      const elapsed = Math.max(1, performance.now() - startTime);
      const dist = Math.abs(lastOffset);
      const velocity = dist / elapsed;
      const shouldCommit = dist >= 56 || (dist >= 22 && velocity >= 0.28);
      const direction: 1 | -1 = mode === 'drag-next' ? 1 : -1;
      mode = 'idle';

      if (shouldCommit) {
        smoothGlideTo(direction);
      } else {
        stage.style.transition = `transform 180ms ${GLIDE_EASING}`;
        stage.style.transform = 'translate3d(0, 0, 0)';
      }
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
  }, [nextItem, prevItem, smoothGlideTo]);

  if (!current) return null;

  const { story, serial } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isWeekend = edition.window_label.includes('周五') || edition.window_label.includes('周末');

  return (
    <div ref={viewportRef} data-testid="reel-viewport" className="flex-1 min-h-0 relative overflow-hidden bg-[var(--bg-paper)]">
      {/* 三屏 GPU 硬件合成舞台：上一篇(-100%) / 当前篇(0%) / 下一篇(+100%) */}
      <div ref={stageRef} data-testid="reel-stage" className="reel-stage relative h-full w-full">
        {prevItem && (
          <section className="absolute inset-x-0 top-0 h-full -translate-y-full pointer-events-none">
            {renderStoryPreviewSlide(prevItem, edition, total)}
          </section>
        )}

        <section className="relative h-full w-full">
          <div ref={innerRef} data-testid="reel-inner" className="reel-inner h-full w-full overflow-y-auto bg-[var(--bg-paper)]">
            <article className="max-w-2xl mx-auto pl-4 pr-[58px] pt-4 pb-10 min-h-full flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">#{serial}</span>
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
                  {story.paragraphs.length > 0 && <p className="story-body-copy">{story.paragraphs[0]}</p>}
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
                    <p key={`${story.id}-p-${pIdx}`} className="story-body-copy">{para}</p>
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
                      信源：{Array.from(new Set(story.sources.map((s) => s.source_name))).slice(0, 3).join(' · ')}
                    </span>
                    <span className="text-[var(--accent-red)] font-semibold shrink-0 whitespace-nowrap">
                      {story.sources.length} 处原文 →
                    </span>
                  </button>
                )}

                {nextItem ? (
                  <button
                    type="button"
                    onClick={() => smoothGlideTo(1)}
                    className="w-full py-3 px-3 bg-[var(--bg-subtle)]/75 text-left space-y-0.5 active:bg-[var(--bg-subtle)]"
                  >
                    <div className="text-[11px] font-semibold text-[var(--accent-red)]">
                      ↑ 继续上滑进入下一篇 · #{nextItem.serial}（{DIMENSION_META[nextItem.story.dimension].shortCn}）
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
        </section>

        {nextItem && (
          <section className="absolute inset-x-0 top-full h-full pointer-events-none">
            {renderStoryPreviewSlide(nextItem, edition, total)}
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
