/**
 * 全屏沉浸式单篇翻页精读器组件（二级沉浸阅读页，自动隐藏底部一级 Tab 栏）。
 *
 * 采用通栏纯净纸媒版面（去除笨重的外套灰框、假露边破框与双底栏叠罗汉）：
 * 1. 顶栏清爽收纳「← 返回列表」、当前板块标识及「脉络 / 复制 / 剪报」快捷图标。
 * 2. 正文与三线表拥有完整屏幕阅读宽度，支持手指左右横滑翻篇及屏幕左右侧边单手轻点翻篇。
 * 3. 底部仅保留唯一一层极简控制栏（上一篇 · 当前篇号/目录跳章 · 下一篇）。
 */

import { useEffect, useRef } from 'react';
import type {
  CompiledStory,
  NewspaperEdition,
  OrderedStoryItem,
  SourceRef,
} from '../types';
import { DIMENSION_META, cleanStoryDateline } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import {
  BookmarkIcon,
  CopyMdIcon,
  ExpandIcon,
  TimelineIcon,
  TocListIcon,
} from './Icons';

interface StoryDeckReaderProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  clippingKeys: Set<string>;
  onChangeIndex: (nextIndex: number) => void;
  onExitToFeed: () => void;
  onOpenToc: () => void;
  onToggleClipping: (story: CompiledStory) => void;
  onCopyMarkdown: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
  onOpenLightbox: (headline: string, visualHtml: string) => void;
  onShowToast: (msg: string) => void;
}

/**
 * 判断触摸起点是否位于需要横向滚动的三线表或宽幅图表内部。
 */
function isInsideHorizontalVisual(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('.three-line-wrap, .editorial-chart'));
}

/**
 * 渲染全屏无干扰单篇翻页精读视图。
 */
export function StoryDeckReader({
  edition,
  items,
  activeIndex,
  clippingKeys,
  onChangeIndex,
  onExitToFeed,
  onOpenToc,
  onToggleClipping,
  onCopyMarkdown,
  onOpenSources,
  onOpenTimeline,
  onOpenLightbox,
  onShowToast,
}: StoryDeckReaderProps) {
  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [safeIndex, edition.id]);

  if (!current) return null;

  const { story, serial } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const editionBadge = edition.edition_type === 'morning' ? '早报' : '晚报';
  const cleanDateline = cleanStoryDateline(story.dateline);

  /**
   * 向前或向后切换一篇报道，首尾边界给出轻提示。
   */
  function stepArticle(delta: number) {
    const next = safeIndex + delta;
    if (next < 0) {
      onShowToast(`已是本期${editionBadge}第 1 篇报道`);
      return;
    }
    if (next >= total) {
      onShowToast(`已读完本期${editionBadge}全部 ${total} 篇报道`);
      return;
    }
    void triggerLightHaptic();
    onChangeIndex(next);
  }

  /**
   * 记录手指触屏起点，为左右横滑翻页做方向判定。
   */
  function handleTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      ignore: isInsideHorizontalVisual(e.target),
    };
  }

  /**
   * 触屏结束时识别左右横滑翻篇手势。
   */
  function handleTouchEnd(e: React.TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      stepArticle(dx < 0 ? 1 : -1);
    }
  }

  const progressWidth = `${((safeIndex + 1) / Math.max(1, total)) * 100}%`;

  return (
    <div className="fixed inset-0 z-30 bg-[var(--bg-paper)] text-[var(--text-ink)] flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* 顶部 2px 刊内篇目阅读进度细线 */}
      <div className="h-[2px] w-full bg-[var(--border-hairline)] shrink-0">
        <div
          className="h-full bg-[var(--accent-red)] transition-[width] duration-200"
          style={{ width: progressWidth }}
        />
      </div>

      {/* 极简沉浸顶栏 */}
      <header className="h-12 px-3 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onExitToFeed}
          className="min-h-[44px] px-1.5 text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1 whitespace-nowrap"
        >
          <span className="text-sm leading-none">←</span>
          <span>列表</span>
        </button>

        <div className="text-xs font-medium text-[var(--text-muted)] truncate">
          {editionBadge} · {DIMENSION_META[story.dimension].cn}
        </div>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onOpenTimeline(story)}
            aria-label="跨期历史脉络"
            className="min-h-[44px] w-9 flex items-center justify-center text-[var(--text-secondary)] active:text-[var(--accent-red)]"
          >
            <TimelineIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onCopyMarkdown(story)}
            aria-label="复制全文 Markdown"
            className="min-h-[44px] w-9 flex items-center justify-center text-[var(--text-secondary)] active:text-[var(--accent-red)]"
          >
            <CopyMdIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onToggleClipping(story)}
            aria-label="收藏剪报"
            className={`min-h-[44px] w-9 flex items-center justify-center ${
              isClipped ? 'text-[var(--accent-red)]' : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookmarkIcon className="w-4 h-4" filled={isClipped} />
          </button>
        </div>
      </header>

      {/* 通栏纯净纸媒阅读正文区 */}
      <div
        ref={scrollBodyRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto relative"
      >
        {/* 左右窄侧边单手轻点翻页热区 */}
        <div
          onClick={() => stepArticle(-1)}
          aria-hidden="true"
          className="fixed left-0 top-16 bottom-16 w-4 z-10"
        />
        <div
          onClick={() => stepArticle(1)}
          aria-hidden="true"
          className="fixed right-0 top-16 bottom-16 w-4 z-10"
        />

        <article className="max-w-2xl mx-auto px-5 pt-4 pb-12">
          {/* 单行不折行编号与电头栏 */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">
                #{serial}
              </span>
              <span className="text-[var(--text-muted)] truncate">{cleanDateline}</span>
            </div>

            {story.followup_tag && (
              <button
                type="button"
                onClick={() => onOpenTimeline(story)}
                className="px-2 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap shrink-0"
              >
                {story.followup_tag}前情 →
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
                className="my-4 p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] cursor-pointer"
              >
                <div dangerouslySetInnerHTML={{ __html: story.visual_html }} />
                <div className="mt-1.5 flex items-center justify-end gap-1 text-xs text-[var(--accent-red)] font-medium">
                  <ExpandIcon className="w-3.5 h-3.5" />
                  <span>点击全屏横滑检视完整数据</span>
                </div>
              </div>
            )}

            {story.paragraphs.slice(1).map((para, pIdx) => (
              <p key={`${story.id}-p-${pIdx}`} className="story-body-copy">
                {para}
              </p>
            ))}
          </div>

          {/* 文末信息溯源块 */}
          {story.sources.length > 0 && (
            <div className="mt-6 pt-3.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="truncate pr-3">
                合稿信源：{story.sources.map((s) => s.source_name).slice(0, 3).join(' · ')}
              </span>
              <button
                type="button"
                onClick={() => onOpenSources(story.headline, story.sources)}
                className="min-h-[36px] font-semibold text-[var(--accent-red)] whitespace-nowrap shrink-0"
              >
                查看 {story.sources.length} 处原文 →
              </button>
            </div>
          )}
        </article>
      </div>

      {/* 唯一一层极简底部翻篇与跳章控制栏 */}
      <footer className="h-[52px] border-t border-[var(--border-rule)] bg-[var(--bg-paper)] grid grid-cols-3 items-center text-xs shrink-0">
        <button
          type="button"
          disabled={safeIndex === 0}
          onClick={() => stepArticle(-1)}
          className="h-full px-4 text-left font-semibold text-[var(--text-ink)] disabled:opacity-35 whitespace-nowrap"
        >
          ‹ 上一篇
        </button>

        <button
          type="button"
          onClick={onOpenToc}
          className="h-full flex items-center justify-center gap-1.5 font-bold text-[var(--text-ink)] whitespace-nowrap active:bg-[var(--bg-subtle)]"
        >
          <TocListIcon className="w-4 h-4 text-[var(--accent-red)]" />
          <span className="tabular-nums">
            {safeIndex + 1} / {total}
          </span>
        </button>

        <button
          type="button"
          disabled={safeIndex >= total - 1}
          onClick={() => stepArticle(1)}
          className="h-full px-4 text-right font-semibold text-[var(--text-ink)] disabled:opacity-35 whitespace-nowrap"
        >
          下一篇 ›
        </button>
      </footer>
    </div>
  );
}
