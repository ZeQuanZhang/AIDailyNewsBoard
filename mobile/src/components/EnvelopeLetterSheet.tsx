/**
 * 信封点击飞出展开的全屏沉浸精读信纸层组件。
 *
 * 视觉与交互设计：
 * 1. 打开时以 300ms GPU 硬件加速弹性动画从信封位置向上放大飞出至全屏，关闭时 210ms 折叠缩回原信封位。
 * 2. 展开后独享全宽无遮挡报刊排版，下滑阅读长文超过 220px 时右下角自动浮现「↑ 回到顶部」悬浮圆钮。
 * 3. 支持顶部返回按钮、小米 HyperOS 边缘侧滑返回一键收起，并在篇尾提供「收起信封」与「直接看下一封」双入口。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { CompiledStory, NewspaperEdition, OrderedStoryItem, SourceRef } from '../types';
import { DIMENSION_META, cleanStoryDateline } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import {
  ArrowLeftIcon,
  ArrowUpToTopIcon,
  BookmarkIcon,
  CopyMdIcon,
  ExpandIcon,
  TimelineIcon,
} from './Icons';
import { EditionColophonFooter } from './EditionFooter';

interface EnvelopeLetterSheetProps {
  edition: NewspaperEdition;
  item: OrderedStoryItem;
  nextItem: OrderedStoryItem | null;
  total: number;
  isClipped: boolean;
  closeTriggerRef: MutableRefObject<(() => void) | null>;
  onClosed: () => void;
  onAdvanceNext: () => void;
  onToggleClipping: (story: CompiledStory) => void;
  onCopyMarkdown: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
  onOpenLightbox: (headline: string, visualHtml: string) => void;
}

type SheetPhase = 'entering' | 'open' | 'closing';

/**
 * 渲染从信封飞出展开的全屏精读信纸视图。
 */
export function EnvelopeLetterSheet({
  edition,
  item,
  nextItem,
  total,
  isClipped,
  closeTriggerRef,
  onClosed,
  onAdvanceNext,
  onToggleClipping,
  onCopyMarkdown,
  onOpenSources,
  onOpenTimeline,
  onOpenLightbox,
}: EnvelopeLetterSheetProps) {
  const [phase, setPhase] = useState<SheetPhase>('entering');
  const [showBackTop, setShowBackTop] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closingTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setPhase('open');
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  useEffect(() => {
    setShowBackTop(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [item.story.id]);

  /**
   * 播放 210ms 折回信封的 GPU 动画并在结束后卸载全屏精读层。
   */
  const triggerSmoothClose = useCallback(() => {
    if (closingTimerRef.current !== undefined) return;
    void triggerLightHaptic();
    setPhase('closing');
    closingTimerRef.current = window.setTimeout(() => {
      closingTimerRef.current = undefined;
      onClosed();
    }, 215);
  }, [onClosed]);

  /**
   * 平滑将长文滚动回正文顶部。
   */
  const handleScrollToArticleTop = useCallback(() => {
    if (!scrollRef.current) return;
    void triggerLightHaptic();
    scrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    closeTriggerRef.current = triggerSmoothClose;
    return () => {
      closeTriggerRef.current = null;
      if (closingTimerRef.current !== undefined) {
        window.clearTimeout(closingTimerRef.current);
      }
    };
  }, [closeTriggerRef, triggerSmoothClose]);

  const { story, serial } = item;
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isVisible = phase === 'open';
  const isClosing = phase === 'closing';

  return (
    <div
      data-testid="letter-sheet"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden"
    >
      <div
        onClick={triggerSmoothClose}
        className={`letter-sheet-backdrop absolute inset-0 bg-[var(--bg-scrim)] ${
          isVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      <div
        className={`relative z-10 flex-1 min-h-0 flex flex-col bg-[var(--bg-paper)] ${
          isClosing ? 'letter-sheet-closing' : 'letter-sheet-panel'
        }`}
        style={{
          transform: isVisible
            ? 'translate3d(0, 0, 0) scale(1)'
            : 'translate3d(0, 56px, 0) scale(0.91)',
          opacity: isVisible ? 1 : 0,
          borderRadius: isVisible ? '0px' : '14px',
        }}
      >
        <header className="pt-[env(safe-area-inset-top)] bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] shrink-0">
          <div className="max-w-2xl mx-auto h-12 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              data-testid="letter-close-btn"
              onClick={triggerSmoothClose}
              className="min-h-[38px] px-2 -ml-1 flex items-center gap-1 text-xs font-semibold text-[var(--text-ink)] active:text-[var(--accent-red)] whitespace-nowrap"
            >
              <ArrowLeftIcon className="w-4 h-4" />
              <span>收起信封</span>
            </button>

            <div className="flex items-center gap-1.5 text-xs min-w-0">
              <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">
                #{serial}/{String(total).padStart(2, '0')}
              </span>
              <span className="text-[var(--text-secondary)] truncate">
                {DIMENSION_META[story.dimension].shortCn}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onToggleClipping(story)}
                aria-label={isClipped ? '移除剪报' : '收入剪报夹'}
                className={`w-9 h-9 flex items-center justify-center ${
                  isClipped ? 'text-[var(--accent-red)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <BookmarkIcon className="w-[18px] h-[18px]" filled={isClipped} />
              </button>
              <button
                type="button"
                onClick={() => onOpenTimeline(story)}
                aria-label="查看历史脉络"
                className="w-9 h-9 flex items-center justify-center text-[var(--text-secondary)]"
              >
                <TimelineIcon className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => onCopyMarkdown(story)}
                aria-label="复制 Markdown"
                className="w-9 h-9 flex items-center justify-center text-[var(--text-secondary)]"
              >
                <CopyMdIcon className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </header>

        <div
          ref={scrollRef}
          data-testid="letter-scroll"
          onScroll={(e) => setShowBackTop(e.currentTarget.scrollTop > 220)}
          className="reel-inner flex-1 min-h-0 overflow-y-auto pb-[calc(24px+env(safe-area-inset-bottom))]"
        >
          <article className="max-w-2xl mx-auto px-4 pt-4 pb-8">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
                <span className="font-semibold text-[var(--text-secondary)] shrink-0">
                  {DIMENSION_META[story.dimension].cn}
                </span>
                <span className="truncate">· {cleanDateline}</span>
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

            <div className="mt-8 pt-4 border-t border-[var(--border-hairline)] space-y-3.5">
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
                <div className="space-y-2">
                  <div className="grid grid-cols-5 gap-2.5">
                    <button
                      type="button"
                      onClick={triggerSmoothClose}
                      className="col-span-2 min-h-[44px] px-3 border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-ink)] active:bg-[var(--bg-subtle)]"
                    >
                      收起信封
                    </button>
                    <button
                      type="button"
                      data-testid="letter-next-btn"
                      onClick={() => {
                        void triggerLightHaptic();
                        onAdvanceNext();
                      }}
                      className="col-span-3 min-h-[44px] px-3 bg-[var(--accent-red)] text-white text-xs font-bold active:opacity-90"
                    >
                      直接看下一封 #{nextItem.serial} →
                    </button>
                  </div>
                  <div className="text-[11.5px] text-[var(--text-muted)] truncate px-0.5">
                    下篇预告：{nextItem.story.headline}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <EditionColophonFooter edition={edition} />
                  <button
                    type="button"
                    onClick={triggerSmoothClose}
                    className="w-full min-h-[44px] border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-ink)] active:bg-[var(--bg-subtle)]"
                  >
                    收起返回信封流
                  </button>
                </div>
              )}
            </div>
          </article>
        </div>

        {/* 长文下滑阅读时自动浮现的右下角「回到顶部」悬浮按钮 */}
        {showBackTop && (
          <button
            type="button"
            data-testid="letter-back-to-top"
            onClick={handleScrollToArticleTop}
            aria-label="回到正文顶部"
            className="absolute right-4 bottom-[calc(20px+env(safe-area-inset-bottom))] z-20 w-10 h-10 rounded-full border border-[var(--border-rule)] bg-[var(--bg-elevated)]/95 text-[var(--accent-red)] shadow-md flex items-center justify-center active:scale-95 transition-transform"
          >
            <ArrowUpToTopIcon className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
