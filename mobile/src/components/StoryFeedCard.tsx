/**
 * 外层清爽高密度报刊导读卡片组件。
 *
 * 采用严肃报刊极简排版（去除了生硬截断的半截表格框、去除了刺眼的游标红框与重复标签）：
 * 1. 一屏可清爽扫读 3~4 条报道，未读标题浓墨深色，已读标题自然变浅灰。
 * 2. 单行电头元信息（永不断行徽章：续报 / 图表 / 三线表），点击卡片即进入全屏沉浸精读页。
 * 3. 视口中央停留满 1.2 秒自动静默记为已读。
 */

import { useEffect, useRef } from 'react';
import type { CompiledStory, OrderedStoryItem, SourceRef } from '../types';
import { cleanStoryDateline, detectVisualBadgeLabel } from '../types';
import { BookmarkIcon } from './Icons';

interface StoryFeedCardProps {
  item: OrderedStoryItem;
  isRead: boolean;
  isClipped: boolean;
  onOpenDeckAt: (index: number) => void;
  onAutoMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
}

/**
 * 格式化卡片底部的多源媒体简称摘要。
 */
function formatSourceSummary(refs: SourceRef[]): string {
  if (refs.length === 0) return '官方通报';
  const uniqueNames: string[] = [];
  for (const r of refs) {
    if (r.source_name && !uniqueNames.includes(r.source_name)) {
      uniqueNames.push(r.source_name);
    }
  }
  const head = uniqueNames.slice(0, 2).join(' · ');
  if (refs.length > 2) {
    return `${head} 等 ${refs.length} 源`;
  }
  return uniqueNames.join(' · ');
}

/**
 * 渲染单张干净利落的报刊导读卡片。
 */
export function StoryFeedCard({
  item,
  isRead,
  isClipped,
  onOpenDeckAt,
  onAutoMarkRead,
  onToggleClipping,
  onOpenSources,
  onOpenTimeline,
}: StoryFeedCardProps) {
  const { story, index, serial } = item;
  const cardRef = useRef<HTMLElement | null>(null);
  const visualBadge = detectVisualBadgeLabel(story.visual_html);
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isLead = story.dimension === 'headline';

  useEffect(() => {
    if (isRead) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    let timerId: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry && entry.isIntersecting) {
          timerId = window.setTimeout(() => {
            onAutoMarkRead(story.id);
          }, 1200);
        } else if (timerId !== undefined) {
          window.clearTimeout(timerId);
          timerId = undefined;
        }
      },
      { threshold: 0.65 }
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [isRead, story.id, onAutoMarkRead]);

  return (
    <article
      ref={cardRef}
      id={`feed-story-${story.id}`}
      data-dimension={story.dimension}
      data-story-index={index}
      onClick={() => onOpenDeckAt(index)}
      className="px-4 py-3.5 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] cursor-pointer active:bg-[var(--bg-subtle)] transition-colors"
    >
      {/* 卡头：编号 + 清洗后电头 + 右侧不折行精致标签 */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
          <span
            className={`tabular-nums font-bold shrink-0 ${
              isRead ? 'text-[var(--text-muted)]' : 'text-[var(--accent-red)]'
            }`}
          >
            {serial}
          </span>
          <span className="truncate">{cleanDateline}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {story.followup_tag && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTimeline(story);
              }}
              className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap"
            >
              {story.followup_tag}
            </button>
          )}
          {visualBadge && (
            <span className="px-1.5 py-0.5 text-[11px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] whitespace-nowrap">
              {visualBadge}
            </span>
          )}
        </div>
      </div>

      {/* 卡身：思源宋体标题（未读浓墨、已读柔和降灰）+ 2 行精炼导语 */}
      <h2
        className={`newspaper-serif font-bold mt-1 ${
          isLead ? 'text-[18.5px] leading-[1.36]' : 'text-[16.5px] leading-[1.38]'
        } ${isRead ? 'text-[var(--text-secondary)]' : 'text-[var(--text-ink)]'}`}
      >
        {story.headline}
      </h2>

      {story.paragraphs.length > 0 && (
        <p className="mt-1 text-[13.5px] leading-[1.58] text-[var(--text-muted)] line-clamp-2">
          {story.paragraphs[0]}
        </p>
      )}

      {/* 卡尾：极简单行媒体出处与一键剪报 */}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (story.sources.length > 0) {
              onOpenSources(story.headline, story.sources);
            }
          }}
          className="py-0.5 pr-2 text-left truncate active:text-[var(--text-ink)]"
        >
          {formatSourceSummary(story.sources)}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleClipping(story);
          }}
          aria-label="收藏剪报"
          className={`py-0.5 pl-2 flex items-center gap-1 shrink-0 whitespace-nowrap ${
            isClipped ? 'text-[var(--accent-red)] font-semibold' : 'text-[var(--text-muted)]'
          }`}
        >
          <BookmarkIcon className="w-3.5 h-3.5" filled={isClipped} />
          <span>{isClipped ? '已剪报' : '剪报'}</span>
        </button>
      </div>
    </article>
  );
}
