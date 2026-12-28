/**
 * 全局快速目录与无级跳章滑杆抽屉组件。
 *
 * 融合《财新周刊》板块目录树与微信读书无级章节滑杆：
 * 1. 从外层吸顶栏右端「≡ 目录」或精读页底部「篇号/总数」唤出，全程零悬浮砖块遮挡新闻正文。
 * 2. 顶部内置无级拖动跳章滑杆，左右滑动实时预览目标篇名，松手秒跳精读页。
 * 3. 严格消除竖排单字折行与重复「续报」标签，支持「全部 / 未读 / 含图表」筛选与五大板块瞬移。
 */

import { useEffect, useMemo, useState } from 'react';
import type { DimensionKey, NewspaperEdition, OrderedStoryItem } from '../types';
import {
  DIMENSION_META,
  cleanStoryDateline,
  detectVisualBadgeLabel,
  getDimensionOrder,
} from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import { SearchIcon } from './Icons';

interface FloatingTocDrawerProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  readSet: Set<string>;
  isOpen: boolean;
  onClose: () => void;
  onSelectStoryIndex: (index: number) => void;
}

type TocFilterMode = 'all' | 'unread' | 'visual';

/**
 * 渲染无断字车祸、集成无级跳章滑杆的全局快速目录抽屉。
 */
export function FloatingTocDrawer({
  edition,
  items,
  activeIndex,
  readSet,
  isOpen,
  onClose,
  onSelectStoryIndex,
}: FloatingTocDrawerProps) {
  const [filterMode, setFilterMode] = useState<TocFilterMode>('all');
  const [showSearch, setShowSearch] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setScrubIdx(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const activeRow = document.getElementById(`toc-story-row-${activeIndex}`);
      if (activeRow) {
        activeRow.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen, activeIndex]);

  const counts = useMemo(() => {
    let unread = 0;
    let visual = 0;
    for (const { story } of items) {
      if (!readSet.has(`${edition.id}:${story.id}`)) unread += 1;
      if (story.visual_html) visual += 1;
    }
    return { total: items.length, unread, visual };
  }, [edition.id, items, readSet]);

  const dimensionGroups = useMemo(() => {
    const order = getDimensionOrder(edition.edition_type);
    const groups: { key: DimensionKey; count: number; firstIndex: number }[] = [];
    for (const dim of order) {
      const matching = items.filter((it) => it.story.dimension === dim);
      if (matching.length > 0) {
        groups.push({
          key: dim,
          count: matching.length,
          firstIndex: matching[0].index,
        });
      }
    }
    return groups;
  }, [edition.edition_type, items]);

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return items.filter(({ story }) => {
      if (filterMode === 'unread' && readSet.has(`${edition.id}:${story.id}`)) {
        return false;
      }
      if (filterMode === 'visual' && !story.visual_html) {
        return false;
      }
      if (q) {
        const hay = `${story.headline} ${story.dateline} ${(story.entities || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [edition.id, filterMode, items, keyword, readSet]);

  if (!isOpen) return null;

  /**
   * 在目录内平滑滚动至目标板块第一篇报道。
   */
  function scrollToDimensionInToc(firstIndex: number) {
    setFilterMode('all');
    setKeyword('');
    window.setTimeout(() => {
      const row = document.getElementById(`toc-story-row-${firstIndex}`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 30);
  }

  /**
   * 选中目录内报道并立即进入该篇精读。
   */
  function handlePickStory(index: number) {
    void triggerLightHaptic();
    onClose();
    onSelectStoryIndex(index);
  }

  /**
   * 松开顶部无级跳章滑杆时直接跳转到目标报道。
   */
  function handleScrubCommit() {
    if (scrubIdx === null) return;
    const target = scrubIdx;
    setScrubIdx(null);
    handlePickStory(target);
  }

  const currentDim = items[activeIndex]?.story.dimension;
  const previewIndex = scrubIdx !== null ? scrubIdx : activeIndex;
  const previewItem = items[previewIndex];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[var(--bg-scrim)] flex items-end justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[var(--bg-paper)] border-t-[2.5px] border-[var(--accent-red)] h-[80dvh] flex flex-col pb-[env(safe-area-inset-bottom)]"
      >
        {/* 紧凑单行顶栏：标题 + 搜索开关 + 收起 */}
        <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="newspaper-serif text-base font-bold text-[var(--text-ink)] truncate">
              {edition.title} · 目录
            </span>
            <span className="tabular-nums text-xs text-[var(--text-muted)] shrink-0">
              {activeIndex + 1}/{counts.total}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSearch((v) => !v)}
              aria-label="目录内搜索"
              className={`min-h-[34px] px-2.5 border text-xs flex items-center gap-1 whitespace-nowrap ${
                showSearch || keyword
                  ? 'border-[var(--accent-red)] text-[var(--accent-red)]'
                  : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
              }`}
            >
              <SearchIcon className="w-3.5 h-3.5" />
              <span>检索</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[34px] px-3 text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-ink)] whitespace-nowrap"
            >
              收起
            </button>
          </div>
        </div>

        {/* 内置无级章节拖动滑杆（拖动实时显示目标标题，松手直接进入该篇） */}
        {items.length > 1 && (
          <div className="px-4 py-2 bg-[var(--bg-subtle)]/70 border-b border-[var(--border-hairline)] space-y-1 shrink-0">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="tabular-nums text-[var(--text-muted)]">01</span>
              <input
                type="range"
                min={0}
                max={items.length - 1}
                value={previewIndex}
                onChange={(e) => setScrubIdx(Number(e.target.value))}
                onTouchEnd={handleScrubCommit}
                onMouseUp={handleScrubCommit}
                aria-label="拖动滑杆快速跳章"
                className="deck-scrubber flex-1"
              />
              <span className="tabular-nums text-[var(--text-muted)]">
                {String(items.length).padStart(2, '0')}
              </span>
            </div>
            {scrubIdx !== null && previewItem && (
              <div className="text-xs truncate text-[var(--accent-red)] font-semibold">
                松手直达 #{previewItem.serial}：{previewItem.story.headline}
              </div>
            )}
          </div>
        )}

        {/* 按需展开的目录检索框 */}
        {showSearch && (
          <div className="px-4 pt-2 shrink-0">
            <input
              type="search"
              autoFocus
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="输入公司、模型或关键词过滤本期目录..."
              className="w-full min-h-[36px] px-3 bg-[var(--bg-elevated)] border border-[var(--border-rule)] text-xs text-[var(--text-ink)] focus:outline-none focus:border-[var(--accent-red)]"
            />
          </div>
        )}

        {/* 单行合并筛选与象限快速定位栏 */}
        <div className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs whitespace-nowrap border-b border-[var(--border-hairline)] shrink-0">
          {(
            [
              ['all', `全部 ${counts.total}`],
              ['unread', `未读 ${counts.unread}`],
              ['visual', `含图表 ${counts.visual}`],
            ] as [TocFilterMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterMode(key)}
              className={`min-h-[30px] px-2.5 font-semibold shrink-0 whitespace-nowrap ${
                filterMode === key
                  ? 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              {label}
            </button>
          ))}

          <span className="mx-1 text-[var(--border-rule)]">|</span>

          {dimensionGroups.map((g) => {
            const isActive = g.key === currentDim && filterMode === 'all';
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => scrollToDimensionInToc(g.firstIndex)}
                className={`min-h-[30px] px-2 border font-medium shrink-0 whitespace-nowrap ${
                  isActive
                    ? 'border-[var(--accent-red)] text-[var(--accent-red)] font-bold'
                    : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
                }`}
              >
                {DIMENSION_META[g.key].shortCn} {g.count}
              </button>
            );
          })}
        </div>

        {/* 零竖排折行的高密度目录列表 */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-[var(--text-muted)]">
              当前筛选条件下暂无匹配报道
            </div>
          ) : (
            filteredItems.map(({ story, index, serial }) => {
              const isCurrent = index === activeIndex;
              const isRead = readSet.has(`${edition.id}:${story.id}`);
              const vBadge = detectVisualBadgeLabel(story.visual_html);
              const cleanDate = cleanStoryDateline(story.dateline);

              return (
                <button
                  key={`toc-${story.id}`}
                  id={`toc-story-row-${index}`}
                  type="button"
                  onClick={() => handlePickStory(index)}
                  className={`w-full text-left px-4 py-2.5 block active:bg-[var(--bg-subtle)] ${
                    isCurrent
                      ? 'bg-[var(--accent-red-soft)] border-l-[3px] border-l-[var(--accent-red)] pl-[13px]'
                      : ''
                  }`}
                >
                  {/* 第一行：全部单行控制，右侧标签严格 whitespace-nowrap 永不竖排断字 */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 text-[var(--text-muted)]">
                      <span
                        className={`tabular-nums font-bold shrink-0 whitespace-nowrap ${
                          isCurrent ? 'text-[var(--accent-red)]' : ''
                        }`}
                      >
                        {serial}
                      </span>
                      <span className="shrink-0 whitespace-nowrap font-medium text-[var(--text-secondary)]">
                        {DIMENSION_META[story.dimension].shortCn}
                      </span>
                      <span className="truncate">· {cleanDate}</span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 text-[10.5px] font-bold bg-[var(--accent-red)] text-white whitespace-nowrap">
                          当前
                        </span>
                      )}
                      {story.followup_tag && (
                        <span className="px-1.5 py-0.5 text-[10.5px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap">
                          {story.followup_tag}
                        </span>
                      )}
                      {vBadge && (
                        <span className="px-1.5 py-0.5 text-[10.5px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] whitespace-nowrap">
                          {vBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 第二行：完整宽幅标题，已读柔和变浅 */}
                  <div
                    className={`newspaper-serif text-[14px] font-bold mt-1 leading-snug ${
                      isRead && !isCurrent
                        ? 'text-[var(--text-muted)]'
                        : 'text-[var(--text-ink)]'
                    }`}
                  >
                    {story.headline}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
