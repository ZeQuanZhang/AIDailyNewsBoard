/**
 * 全局常驻右下角拇指悬浮目录胶囊与《经济学人》/《财新周刊》式快速目录抽屉组件。
 *
 * 解决 60~90 篇长报途中无法够到顶部目录的痛点：
 * 1. 在外层导读卡片流右下角拇指舒适区常驻「≡ 目录 · 当前/总数」胶囊按钮。
 * 2. 唤出抽屉时自动将当前正在阅读的那一篇居中并以朱砂红左竖线高亮。
 * 3. 支持「全部 / 仅未读 / 含图表与三线表」一键过滤、刊内标题即时检索及五大象限一键瞬移。
 */

import { useEffect, useMemo, useState } from 'react';
import type { DimensionKey, NewspaperEdition, OrderedStoryItem } from '../types';
import { DIMENSION_META, detectVisualBadgeLabel, getDimensionOrder } from '../types';
import { triggerLightHaptic } from '../services/nativeBridge';
import { SearchIcon, TocListIcon } from './Icons';

interface FloatingTocDrawerProps {
  edition: NewspaperEdition;
  items: OrderedStoryItem[];
  activeIndex: number;
  readSet: Set<string>;
  showFloatingPill: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onSelectStoryIndex: (index: number) => void;
}

type TocFilterMode = 'all' | 'unread' | 'visual';

/**
 * 渲染右下角悬浮快速目录胶囊与上滑式结构化目录抽屉。
 */
export function FloatingTocDrawer({
  edition,
  items,
  activeIndex,
  readSet,
  showFloatingPill,
  isOpen,
  onOpen,
  onClose,
  onSelectStoryIndex,
}: FloatingTocDrawerProps) {
  const [filterMode, setFilterMode] = useState<TocFilterMode>('all');
  const [keyword, setKeyword] = useState('');

  // 每次打开目录抽屉时，自动滚动定位到当前正在阅读的篇目行
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      const activeRow = document.getElementById(`toc-story-row-${activeIndex}`);
      if (activeRow) {
        activeRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 50);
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

  /**
   * 在目录抽屉内将列表平滑滚动到指定板块的首篇报道处。
   */
  function scrollToDimensionInToc(firstIndex: number) {
    setFilterMode('all');
    setKeyword('');
    window.setTimeout(() => {
      const row = document.getElementById(`toc-story-row-${firstIndex}`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 35);
  }

  /**
   * 选中目录内某一篇报道，触发微振并立即跳转。
   */
  function handlePickStory(index: number) {
    void triggerLightHaptic();
    onClose();
    onSelectStoryIndex(index);
  }

  const currentDim = items[activeIndex]?.story.dimension;

  return (
    <>
      {showFloatingPill && items.length > 0 && (
        <button
          type="button"
          onClick={() => {
            void triggerLightHaptic();
            onOpen();
          }}
          className="fixed right-4 bottom-[calc(68px+env(safe-area-inset-bottom))] z-30 min-h-[44px] px-4 bg-[var(--text-ink)] text-[var(--bg-paper)] shadow-lg flex items-center gap-2 text-xs font-bold active:opacity-90"
        >
          <TocListIcon className="w-4 h-4" />
          <span>目录</span>
          <span className="tabular-nums opacity-85">
            {Math.min(items.length, activeIndex + 1)}/{items.length}
          </span>
        </button>
      )}

      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-50 bg-[var(--bg-scrim)] flex items-end justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--bg-paper)] border-t-[3px] border-[var(--accent-red)] max-h-[82dvh] flex flex-col pb-[env(safe-area-inset-bottom)]"
          >
            {/* 抽屉头部：动态显示早报或晚报标题 */}
            <div className="px-4 pt-3 pb-2.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="text-[11px] font-bold tracking-wider text-[var(--accent-red)]">
                  QUICK-JUMP CONTENTS · 《{edition.title}》全局目录
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                  {edition.issue_date} · 已自动定位当前阅读位置，点任意标题瞬移
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-3 text-xs font-semibold border border-[var(--border-rule)] text-[var(--text-secondary)] shrink-0"
              >
                收起
              </button>
            </div>

            {/* 三态快捷过滤拨片 + 本期目录内搜索 */}
            <div className="px-4 pt-2.5 space-y-2 shrink-0">
              <div className="grid grid-cols-3 border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-xs font-semibold">
                {(
                  [
                    ['all', `全部 (${counts.total})`],
                    ['unread', `仅未读 (${counts.unread})`],
                    ['visual', `含图表 (${counts.visual})`],
                  ] as [TocFilterMode, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilterMode(key)}
                    className={`min-h-[38px] ${
                      filterMode === key
                        ? 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <SearchIcon className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="在本期目录内快速过滤公司、模型或电头..."
                  className="w-full min-h-[38px] pl-8 pr-3 bg-[var(--bg-elevated)] border border-[var(--border-rule)] text-xs text-[var(--text-ink)] focus:outline-none focus:border-[var(--accent-red)]"
                />
              </div>
            </div>

            {/* 五大象限一键瞬移胶囊（按早报/晚报镜像顺序排列） */}
            <div className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-xs whitespace-nowrap border-b border-[var(--border-hairline)] shrink-0">
              {dimensionGroups.map((g) => {
                const isActive = g.key === currentDim;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => scrollToDimensionInToc(g.firstIndex)}
                    className={`min-h-[34px] px-2.5 border font-semibold ${
                      isActive
                        ? 'border-[var(--accent-red)] bg-[var(--accent-red-soft)] text-[var(--accent-red)]'
                        : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {DIMENSION_META[g.key].shortCn} ({g.count})
                  </button>
                );
              })}
            </div>

            {/* 高密度编号目录树 */}
            <div className="flex-1 overflow-y-auto px-3 py-1.5 divide-y divide-[var(--border-hairline)]">
              {filteredItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  当前筛选条件下暂无匹配报道
                </div>
              ) : (
                filteredItems.map(({ story, index, serial }) => {
                  const isCurrent = index === activeIndex;
                  const isRead = readSet.has(`${edition.id}:${story.id}`);
                  const vBadge = detectVisualBadgeLabel(story.visual_html);

                  return (
                    <button
                      key={`toc-${story.id}`}
                      id={`toc-story-row-${index}`}
                      type="button"
                      onClick={() => handlePickStory(index)}
                      className={`w-full text-left px-2.5 py-2.5 flex items-start justify-between gap-2.5 active:bg-[var(--bg-subtle)] ${
                        isCurrent
                          ? 'bg-[var(--accent-red-soft)] border-l-4 border-l-[var(--accent-red)]'
                          : ''
                      }`}
                    >
                      <div className={`min-w-0 flex-1 ${isRead && !isCurrent ? 'opacity-60' : ''}`}>
                        <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <span
                            className={`tabular-nums font-bold ${
                              isCurrent ? 'text-[var(--accent-red)]' : ''
                            }`}
                          >
                            {serial}
                          </span>
                          <span>{DIMENSION_META[story.dimension].shortCn}</span>
                          <span>· {story.dateline}</span>
                          {isCurrent && (
                            <span className="font-bold text-[var(--accent-red)]">
                              · 当前位置
                            </span>
                          )}
                        </div>
                        <div className="newspaper-serif text-[13.5px] font-bold text-[var(--text-ink)] mt-0.5 leading-snug">
                          {story.headline}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {vBadge && (
                          <span className="px-1.5 py-0.5 text-[11px] font-semibold border border-[var(--accent-red)]/50 text-[var(--accent-red)]">
                            {vBadge}
                          </span>
                        )}
                        {story.followup_tag && (
                          <span className="px-1.5 py-0.5 text-[11px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)]">
                            {story.followup_tag}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
