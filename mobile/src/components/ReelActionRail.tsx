/**
 * 抖音式右侧大拇指竖排极简操作列组件。
 *
 * 固定悬浮在信封卡片右侧预留的 56px 专属安全留白槽内，绝不遮挡任何标题或简介字符，
 * 依次提供：回到顶部（首封以外动态浮现）、剪报收藏、原文出处、历史脉络、复制 Markdown、目录与跳过下封。
 */

import type { CompiledStory, SourceRef } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import {
  ArrowUpToTopIcon,
  BookmarkIcon,
  ChevronDownIcon,
  CopyMdIcon,
  SourceLinkIcon,
  TimelineIcon,
  TocListIcon,
} from './Icons';

interface ReelActionRailProps {
  story: CompiledStory;
  currentIndex: number;
  totalCount: number;
  isClipped: boolean;
  hasNext: boolean;
  onBackToTop: () => void;
  onToggleClipping: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
  onCopyMarkdown: (story: CompiledStory) => void;
  onOpenToc: () => void;
  onSkipNext: () => void;
}

/**
 * 渲染位于屏幕右下侧大拇指弧线落点的竖排极简交互栏。
 */
export function ReelActionRail({
  story,
  currentIndex,
  totalCount,
  isClipped,
  hasNext,
  onBackToTop,
  onToggleClipping,
  onOpenSources,
  onOpenTimeline,
  onCopyMarkdown,
  onOpenToc,
  onSkipNext,
}: ReelActionRailProps) {
  return (
    <aside
      aria-label="快捷阅读操作栏"
      className="absolute right-1.5 bottom-4 z-20 w-[46px] flex flex-col items-center gap-3 text-[10.5px] text-[var(--text-secondary)]"
    >
      {currentIndex > 0 && (
        <button
          type="button"
          data-testid="reel-back-to-top"
          onClick={onBackToTop}
          aria-label="回到第 1 封"
          className="flex flex-col items-center gap-0.5 text-[var(--accent-red)] font-bold active:scale-95 transition-transform"
        >
          <span className="w-8 h-8 rounded-full border border-[var(--accent-red)]/45 bg-[var(--bg-elevated)] flex items-center justify-center shadow-xs">
            <ArrowUpToTopIcon className="w-4 h-4" />
          </span>
          <span className="whitespace-nowrap">顶部</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => onToggleClipping(story)}
        className={`flex flex-col items-center gap-0.5 active:scale-95 transition-transform ${
          isClipped ? 'text-[var(--accent-red)] font-bold' : ''
        }`}
      >
        <BookmarkIcon className="w-5 h-5" filled={isClipped} />
        <span className="whitespace-nowrap">{isClipped ? '已剪' : '剪报'}</span>
      </button>

      {story.sources.length > 0 && (
        <button
          type="button"
          onClick={() => onOpenSources(story.headline, story.sources)}
          className="flex flex-col items-center gap-0.5 active:scale-95 transition-transform"
        >
          <SourceLinkIcon className="w-5 h-5" />
          <span className="tabular-nums whitespace-nowrap">{story.sources.length}源</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => onOpenTimeline(story)}
        className="relative flex flex-col items-center gap-0.5 active:scale-95 transition-transform"
      >
        <TimelineIcon className="w-5 h-5" />
        {story.followup_tag && (
          <span className="absolute -top-0.5 right-1 w-2 h-2 rounded-full bg-[var(--accent-red)]" />
        )}
        <span className="whitespace-nowrap">脉络</span>
      </button>

      <button
        type="button"
        onClick={() => onCopyMarkdown(story)}
        className="flex flex-col items-center gap-0.5 active:scale-95 transition-transform"
      >
        <CopyMdIcon className="w-5 h-5" />
        <span className="whitespace-nowrap">复制</span>
      </button>

      <button
        type="button"
        onClick={() => {
          void triggerLightHaptic();
          onOpenToc();
        }}
        className="flex flex-col items-center gap-0.5 active:scale-95 transition-transform text-[var(--text-ink)] font-semibold"
      >
        <TocListIcon className="w-5 h-5 text-[var(--accent-red)]" />
        <span className="tabular-nums whitespace-nowrap">
          {currentIndex + 1}/{totalCount}
        </span>
      </button>

      {hasNext && (
        <button
          type="button"
          onClick={onSkipNext}
          aria-label="跳过并进入下一封"
          className="mt-0.5 w-8 h-8 rounded-full border border-[var(--border-rule)] bg-[var(--bg-elevated)]/95 text-[var(--text-ink)] flex items-center justify-center shadow-xs active:bg-[var(--accent-red-soft)] active:text-[var(--accent-red)]"
        >
          <ChevronDownIcon className="w-4 h-4" />
        </button>
      )}
    </aside>
  );
}
