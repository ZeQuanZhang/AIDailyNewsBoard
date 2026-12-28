/**
 * 外层高干货报刊导读卡片组件（融合 Readhub 事件聚合卡与好奇心日报图表外露预览）。
 *
 * 每篇深度报道封装为独立冷灰纸卡片：
 * 1. 自动视口停留已读追踪（IntersectionObserver 停留 1.1 秒自动静默记为已读）。
 * 2. 卡头展示刊内连续编号、板块电头、续报/补报前情按钮及图表/三线表标识。
 * 3. 卡身展示思源宋体加粗标题、3 行核心事实导语，并直接外露迷你矢量 SVG 图表或三线表预览。
 * 4. 卡尾提供合稿媒体名溯源、一键剪报及「翻牌精读 →」直达入口。
 */

import { useEffect, useRef } from 'react';
import type { CompiledStory, OrderedStoryItem, SourceRef } from '../types';
import { DIMENSION_META, detectVisualBadgeLabel } from '../types';
import { BookmarkIcon } from './Icons';

interface StoryFeedCardProps {
  item: OrderedStoryItem;
  isRead: boolean;
  isClipped: boolean;
  isCurrentCursor: boolean;
  onOpenDeckAt: (index: number) => void;
  onAutoMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onOpenSources: (headline: string, refs: SourceRef[]) => void;
  onOpenTimeline: (story: CompiledStory) => void;
}

/**
 * 格式化卡片底部的多源媒体简称摘要（如「IT之家 · TechCrunch 等 4 源」）。
 */
function formatSourceSummary(refs: SourceRef[]): string {
  if (refs.length === 0) return '官方一手通报';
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
  return `${head} (${refs.length} 源)`;
}

/**
 * 渲染单张高信息密度报刊导读卡片。
 */
export function StoryFeedCard({
  item,
  isRead,
  isClipped,
  isCurrentCursor,
  onOpenDeckAt,
  onAutoMarkRead,
  onToggleClipping,
  onOpenSources,
  onOpenTimeline,
}: StoryFeedCardProps) {
  const { story, index, serial } = item;
  const cardRef = useRef<HTMLElement | null>(null);
  const visualBadge = detectVisualBadgeLabel(story.visual_html);
  const isLead = story.dimension === 'headline';

  // 当卡片进入阅读视口中央区域并停留满 1.1 秒后，自动静默记为已读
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
          }, 1100);
        } else if (timerId !== undefined) {
          window.clearTimeout(timerId);
          timerId = undefined;
        }
      },
      { threshold: 0.6 }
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
      className={`p-3.5 bg-[var(--bg-elevated)] border transition-colors cursor-pointer active:bg-[var(--bg-subtle)] ${
        isCurrentCursor
          ? 'border-[var(--accent-red)]'
          : 'border-[var(--border-rule)]'
      }`}
    >
      {/* 卡头：未读红点 + 刊内编号 + 板块电头 + 续报/图表徽章 */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          {!isRead && (
            <span
              className="w-2 h-2 rounded-full bg-[var(--accent-red)] shrink-0"
              aria-label="未读"
            />
          )}
          <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">
            #{serial}
          </span>
          <span className="font-semibold text-[var(--text-secondary)] truncate">
            {DIMENSION_META[story.dimension].shortCn} · {story.dateline}
          </span>
          {story.followup_tag && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTimeline(story);
              }}
              className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] shrink-0"
            >
              {story.followup_tag}前情
            </button>
          )}
        </div>

        {visualBadge ? (
          <span className="px-1.5 py-0.5 text-[11px] font-semibold border border-[var(--accent-red)]/50 text-[var(--accent-red)] shrink-0">
            含{visualBadge}
          </span>
        ) : (
          <span className="text-[11px] text-[var(--text-muted)] shrink-0">
            {isRead ? '已读' : '未读'}
          </span>
        )}
      </div>

      {/* 卡身：思源宋体标题 + 3 行核心事实导语 */}
      <h2
        className={`newspaper-serif font-bold text-[var(--text-ink)] mt-1.5 ${
          isLead ? 'story-lead-copy' : 'story-title-copy'
        } ${isRead ? 'opacity-80' : ''}`}
      >
        {story.headline}
      </h2>

      {story.paragraphs.length > 0 && (
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-secondary)] line-clamp-3">
          {story.paragraphs[0]}
        </p>
      )}

      {/* 好奇心日报风格：直接在外层导读卡片露出迷你矢量 SVG 图表或三线表预览 */}
      {story.visual_html && (
        <div
          className="card-visual-preview mt-2.5"
          dangerouslySetInnerHTML={{ __html: story.visual_html }}
        />
      )}

      {/* 卡尾：Readhub 式合稿信源直达 + 剪报 + 翻牌精读引导（>=40px 触控热区） */}
      <div className="mt-2.5 pt-1.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (story.sources.length > 0) {
              onOpenSources(story.headline, story.sources);
            }
          }}
          className="min-h-[40px] pr-2 text-left truncate active:text-[var(--text-ink)]"
        >
          {formatSourceSummary(story.sources)}
        </button>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleClipping(story);
            }}
            className={`min-h-[40px] px-1.5 flex items-center gap-1 ${
              isClipped
                ? 'text-[var(--accent-red)] font-bold'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookmarkIcon className="w-3.5 h-3.5" filled={isClipped} />
            <span>{isClipped ? '已剪报' : '剪报'}</span>
          </button>

          <span className="font-semibold text-[var(--text-ink)]">翻牌精读 →</span>
        </div>
      </div>
    </article>
  );
}
