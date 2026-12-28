/**
 * 内层左右翻牌精读舱组件（融合《经济学人》翻页感与微信读书/番茄小说单手交互人体工学）。
 *
 * 核心能力：
 * 1. 单卡内部纵向沉浸精读完整多段报道、矢量 SVG 图表与报刊三线表，翻到即自动标为已读。
 * 2. 支持手指左右横滑切换上下篇、单手轻点屏幕左右边缘快速翻牌，右侧微露下一张卡片边沿。
 * 3. 底部配备微信读书同款「无级盲狙拖动滑杆」，拖动时屏幕中央实时浮现目标卡片标题气泡，松手秒跳。
 */

import { useEffect, useRef, useState } from 'react';
import type {
  CompiledStory,
  NewspaperEdition,
  OrderedStoryItem,
  SourceRef,
} from '../types';
import { DIMENSION_META, detectVisualBadgeLabel } from '../types';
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
 * 判断触摸起点是否位于需要横向滚动的三线表或宽幅图表内部，防止翻牌手势抢占表格横滑。
 */
function isInsideHorizontalScrollableVisual(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('.three-line-wrap, .editorial-chart'));
}

/**
 * 渲染单篇独立卡片精读舱、单手边缘翻牌热区与底部无级章节盲狙滑杆。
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
  const cardScrollRef = useRef<HTMLDivElement | null>(null);

  const [scrubPreviewIdx, setScrubPreviewIdx] = useState<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(null);

  // 每次翻到新卡片时将卡片内部滚动条重置到卡顶
  useEffect(() => {
    if (cardScrollRef.current) {
      cardScrollRef.current.scrollTop = 0;
    }
  }, [safeIndex, edition.id]);

  if (!current) return null;

  const { story, serial } = current;
  const total = items.length;
  const isClipped = clippingKeys.has(`${edition.id}:${story.id}`);
  const editionBadge = edition.edition_type === 'morning' ? '早报' : '晚报';

  /**
   * 向前或向后翻动一张报道卡片，首尾边界给出清晰提示。
   */
  function stepCard(delta: number) {
    const next = safeIndex + delta;
    if (next < 0) {
      onShowToast(`已是本期《${edition.title}》第 1 篇头版报道`);
      return;
    }
    if (next >= total) {
      onShowToast(`已读完本期《${edition.title}》全部 ${total} 张卡片`);
      return;
    }
    void triggerLightHaptic();
    onChangeIndex(next);
  }

  /**
   * 记录手指触屏起点，为左右横滑翻牌做方向判定。
   */
  function handleTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      ignore: isInsideHorizontalScrollableVisual(e.target),
    };
  }

  /**
   * 在触屏结束时判定是否构成有效左右横滑翻牌手势。
   */
  function handleTouchEnd(e: React.TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.ignore) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) >= 54 && Math.abs(dx) > Math.abs(dy) * 1.35) {
      if (dx < 0) {
        stepCard(1);
      } else {
        stepCard(-1);
      }
    }
  }

  /**
   * 在拖动底部无级滑杆过程中实时更新屏幕中央的目标卡片预览气泡。
   */
  function handleScrubInput(rawVal: string) {
    const idx = Number(rawVal);
    if (Number.isFinite(idx)) {
      setScrubPreviewIdx(idx);
    }
  }

  /**
   * 松开底部无级滑杆时正式空降切换到目标卡片并收起预览气泡。
   */
  function handleScrubCommit() {
    if (scrubPreviewIdx === null) return;
    const target = scrubPreviewIdx;
    setScrubPreviewIdx(null);
    if (target !== safeIndex) {
      void triggerLightHaptic();
      onChangeIndex(target);
      onShowToast(`已空降定位至第 ${String(target + 1).padStart(2, '0')} 篇`);
    }
  }

  const previewItem =
    scrubPreviewIdx !== null ? items[scrubPreviewIdx] || current : null;
  const previewVisual = previewItem
    ? detectVisualBadgeLabel(previewItem.story.visual_html)
    : '';

  return (
    <div className="pt-[env(safe-area-inset-top)] h-[calc(100dvh-57px-env(safe-area-inset-bottom))] flex flex-col bg-[var(--bg-subtle)]">
      {/* 精读舱紧凑顶栏 */}
      <div className="px-3.5 min-h-[48px] bg-[var(--bg-paper)] border-b border-[var(--border-rule)] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onExitToFeed}
          className="min-h-[44px] pr-3 text-xs font-bold text-[var(--text-ink)] flex items-center gap-1"
        >
          <span>← 卡片流</span>
        </button>

        <div className="text-xs font-semibold text-center truncate">
          <span className="text-[var(--text-muted)] mr-1.5">{editionBadge}</span>
          <span className="tabular-nums font-bold text-[var(--accent-red)]">
            第 {serial} / {String(total).padStart(2, '0')} 篇
          </span>
        </div>

        <button
          type="button"
          onClick={() => onToggleClipping(story)}
          className={`min-h-[44px] pl-2.5 text-xs font-semibold flex items-center gap-1 ${
            isClipped ? 'text-[var(--accent-red)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          <BookmarkIcon className="w-4 h-4" filled={isClipped} />
          <span>{isClipped ? '已剪' : '剪报'}</span>
        </button>
      </div>

      {/* 中部独立纸媒卡片区（含左右边缘单手轻点翻牌热区 + 右侧下一张露边） */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex-1 min-h-0 max-w-2xl w-full mx-auto p-2.5 pr-3.5 flex items-stretch relative"
      >
        {/* 左侧边缘 22px 单手轻点上一张隐形热区 */}
        <div
          onClick={() => stepCard(-1)}
          aria-hidden="true"
          className="absolute left-0 top-10 bottom-10 w-[22px] z-10"
        />

        {/* 单篇深度报道纸张主体 */}
        <div
          ref={cardScrollRef}
          className="flex-1 bg-[var(--bg-elevated)] border border-[var(--border-rule)] px-4 pt-3.5 pb-6 overflow-y-auto"
        >
          <div className="pb-2 mb-2.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-[var(--accent-red)]">
                {DIMENSION_META[story.dimension].cn} · {story.dateline}
              </span>
              {story.followup_tag && (
                <button
                  type="button"
                  onClick={() => onOpenTimeline(story)}
                  className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)]"
                >
                  查看{story.followup_tag}前情
                </button>
              )}
            </div>
            <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
              #{serial}
            </span>
          </div>

          <h1 className="newspaper-serif story-lead-copy font-bold text-[var(--text-ink)]">
            {story.headline}
          </h1>

          {story.paragraphs.length > 0 && (
            <p className="story-body-copy mt-3 mb-3">{story.paragraphs[0]}</p>
          )}

          {story.visual_html && (
            <div
              onClick={() => onOpenLightbox(story.headline, story.visual_html)}
              className="my-3.5 cursor-pointer"
            >
              <div dangerouslySetInnerHTML={{ __html: story.visual_html }} />
              <div className="mt-1 flex items-center justify-end gap-1 text-xs text-[var(--accent-red)] font-medium">
                <ExpandIcon className="w-3.5 h-3.5" />
                <span>轻点全屏宽幅检视图表数据</span>
              </div>
            </div>
          )}

          {story.paragraphs.slice(1).map((para, pIdx) => (
            <p key={`${story.id}-dp-${pIdx}`} className="story-body-copy mb-3 last:mb-0">
              {para}
            </p>
          ))}

          {/* 卡内底部深度工具条（全部 >=44px 触控高度） */}
          <div className="mt-5 pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-3">
              {story.sources.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenSources(story.headline, story.sources)}
                  className="min-h-[44px] px-1 font-medium active:text-[var(--accent-red)]"
                >
                  源引 {story.sources.length} 处
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenTimeline(story)}
                className="min-h-[44px] px-1 flex items-center gap-1 active:text-[var(--accent-red)]"
              >
                <TimelineIcon className="w-3.5 h-3.5" />
                <span>历史脉络</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onCopyMarkdown(story)}
              className="min-h-[44px] px-2 flex items-center gap-1 active:text-[var(--accent-red)]"
            >
              <CopyMdIcon className="w-3.5 h-3.5" />
              <span>复制全文 Markdown</span>
            </button>
          </div>
        </div>

        {/* 右侧下一张卡片露边暗示（点击或轻点右缘直接翻下一张） */}
        {safeIndex < total - 1 && (
          <button
            type="button"
            onClick={() => stepCard(1)}
            aria-label="翻到下一张报道卡片"
            className="w-2.5 ml-1.5 bg-[var(--bg-elevated)] border-t border-b border-l border-[var(--border-rule)] shrink-0 active:bg-[var(--accent-red-soft)]"
          />
        )}

        {/* 右侧边缘 22px 单手轻点下一张隐形热区 */}
        <div
          onClick={() => stepCard(1)}
          aria-hidden="true"
          className="absolute right-0 top-10 bottom-10 w-[22px] z-10"
        />

        {/* 微信读书同款：拖动滑杆时屏幕中央浮现的目标卡片盲狙预览气泡 */}
        {previewItem && (
          <div className="absolute left-5 right-6 bottom-5 z-30 p-3.5 bg-[var(--bg-paper)] border border-[var(--border-rule)] border-l-4 border-l-[var(--accent-red)] shadow-xl pointer-events-none">
            <div className="tabular-nums text-xs font-bold text-[var(--accent-red)]">
              松手空降 · #{previewItem.serial} / {String(total).padStart(2, '0')} ·{' '}
              {DIMENSION_META[previewItem.story.dimension].shortCn}
              {previewVisual ? ` · [含${previewVisual}]` : ''}
            </div>
            <div className="newspaper-serif text-sm font-bold text-[var(--text-ink)] mt-1 leading-snug line-clamp-2">
              {previewItem.story.headline}
            </div>
          </div>
        )}
      </div>

      {/* 底部无级盲狙拖动滑杆 + 三大拇指热区翻牌栏 */}
      <div className="bg-[var(--bg-paper)] border-t border-[var(--border-rule)] px-3.5 pt-2 pb-2 shrink-0">
        <div className="max-w-2xl mx-auto space-y-1.5">
          {total > 1 && (
            <div className="flex items-center gap-2.5 text-xs">
              <span className="tabular-nums text-[var(--text-muted)]">01</span>
              <input
                type="range"
                min={0}
                max={total - 1}
                value={scrubPreviewIdx !== null ? scrubPreviewIdx : safeIndex}
                onChange={(e) => handleScrubInput(e.target.value)}
                onTouchEnd={handleScrubCommit}
                onMouseUp={handleScrubCommit}
                onKeyUp={handleScrubCommit}
                aria-label="无级拖动跳转报道卡片"
                className="deck-scrubber flex-1"
              />
              <span className="tabular-nums text-[var(--text-muted)]">
                {String(total).padStart(2, '0')}
              </span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => stepCard(-1)}
              className="min-h-[44px] border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-[var(--text-ink)] disabled:opacity-40"
            >
              ‹ 上一张卡
            </button>
            <button
              type="button"
              onClick={onOpenToc}
              className="tabular-nums min-h-[44px] bg-[var(--text-ink)] text-[var(--bg-paper)] flex items-center justify-center gap-1.5 font-bold"
            >
              <TocListIcon className="w-4 h-4" />
              <span>
                目录 {safeIndex + 1}/{total}
              </span>
            </button>
            <button
              type="button"
              disabled={safeIndex >= total - 1}
              onClick={() => stepCard(1)}
              className="min-h-[44px] border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-[var(--text-ink)] disabled:opacity-40"
            >
              下一张卡 ›
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
