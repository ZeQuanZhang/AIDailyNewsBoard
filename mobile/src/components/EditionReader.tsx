/**
 * 纸媒双层阅读引擎组件（外层清爽导读卡片流 + 内层全屏沉浸单篇翻页阅读器）。
 *
 * 统筹协调：
 * 1. 外层紧凑卡片流（一屏扫 3~4 篇）与内层全屏沉浸阅读页切换，保持离开时的精确滚动位置。
 * 2. 全局快速目录抽屉（支持从吸顶栏右端或精读页底部唤出，点击目录项直接打开该篇精读）。
 * 3. 多源出处抽屉、跨期历史脉络抽屉、全屏宽幅图表检视层及安卓侧滑返回逐层消费栈。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type {
  BookmarkedClipping,
  CompiledStory,
  ConnectionSettings,
  DimensionKey,
  NewspaperEdition,
  OrderedStoryItem,
  ReaderEntryMode,
  SourceRef,
} from '../types';
import {
  DIMENSION_META,
  buildOrderedEditionStories,
  getDimensionOrder,
} from '../types';
import {
  formatStoryAsMarkdown,
  loadEditionCursorIndex,
  saveEditionCursorIndex,
} from '../services/offlineStore';
import { triggerLightHaptic } from '../services/nativeBridge';
import { StoryFeedCard } from './StoryFeedCard';
import { StoryDeckReader } from './StoryDeckReader';
import { FloatingTocDrawer } from './FloatingTocDrawer';
import { EditionColophonFooter } from './EditionFooter';
import {
  SourceAttributionModal,
  TimelineHistoryModal,
  VisualLightboxModal,
} from './StoryModals';

interface EditionReaderProps {
  edition: NewspaperEdition;
  conn: ConnectionSettings;
  viewMode: ReaderEntryMode;
  onChangeViewMode: (mode: ReaderEntryMode) => void;
  tocOpen: boolean;
  onSetTocOpen: (open: boolean) => void;
  readSet: Set<string>;
  clippings: BookmarkedClipping[];
  focusStoryId: string;
  onClearFocusStory: () => void;
  onMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onJumpCrossEditionStory: (editionId: string, storyId: string) => void;
  onProgressUpdate: (pct: number, activeDim: DimensionKey) => void;
  backHandlerRef: MutableRefObject<(() => boolean) | null>;
}

/**
 * 渲染支持「清爽导读卡片流 + 全屏沉浸翻页精读 + 全局快速目录」的阅读视图。
 */
export function EditionReader({
  edition,
  conn,
  viewMode,
  onChangeViewMode,
  tocOpen,
  onSetTocOpen,
  readSet,
  clippings,
  focusStoryId,
  onClearFocusStory,
  onMarkRead,
  onToggleClipping,
  onJumpCrossEditionStory,
  onProgressUpdate,
  backHandlerRef,
}: EditionReaderProps) {
  const orderedItems = useMemo(() => buildOrderedEditionStories(edition), [edition]);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    loadEditionCursorIndex(edition.id)
  );
  const [toastMsg, setToastMsg] = useState('');
  const savedFeedScrollRef = useRef<number>(0);

  const [sourceModal, setSourceModal] = useState<{
    headline: string;
    refs: SourceRef[];
  } | null>(null);
  const [timelineStory, setTimelineStory] = useState<CompiledStory | null>(null);
  const [lightboxData, setLightboxData] = useState<{
    headline: string;
    visualHtml: string;
  } | null>(null);

  /**
   * 展示底部轻量操作提示。
   */
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, 2000);
  }, []);

  useEffect(() => {
    const saved = loadEditionCursorIndex(edition.id);
    const clamped = Math.min(Math.max(0, saved), Math.max(0, orderedItems.length - 1));
    setActiveIndex(clamped);
    savedFeedScrollRef.current = 0;
    if (viewMode === 'feed') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [edition.id, orderedItems.length]);

  useEffect(() => {
    if (!focusStoryId || orderedItems.length === 0) return;
    const hit = orderedItems.find((it) => it.story.id === focusStoryId);
    if (hit) {
      savedFeedScrollRef.current = window.scrollY;
      setActiveIndex(hit.index);
      saveEditionCursorIndex(edition.id, hit.index);
      onMarkRead(hit.story.id);
      onChangeViewMode('deck');
    }
    onClearFocusStory();
  }, [
    edition.id,
    focusStoryId,
    onChangeViewMode,
    onClearFocusStory,
    onMarkRead,
    orderedItems,
  ]);

  useEffect(() => {
    if (orderedItems.length === 0) return;
    const clamped = Math.min(Math.max(0, activeIndex), orderedItems.length - 1);
    const cur = orderedItems[clamped];
    if (!cur) return;
    saveEditionCursorIndex(edition.id, clamped);

    if (viewMode === 'deck') {
      onMarkRead(cur.story.id);
      const pct = ((clamped + 1) / orderedItems.length) * 100;
      onProgressUpdate(pct, cur.story.dimension);
    }
  }, [activeIndex, edition.id, onMarkRead, onProgressUpdate, orderedItems, viewMode]);

  useEffect(() => {
    if (viewMode !== 'feed' || orderedItems.length === 0) return;
    let ticking = false;

    /**
     * 计算列表滚动进度与视口顶部当前所在的板块。
     */
    function syncFeedScrollState() {
      const totalScroll = document.documentElement.scrollHeight - window.innerHeight;
      const pct =
        totalScroll > 20
          ? Math.min(100, Math.max(0, (window.scrollY / totalScroll) * 100))
          : 0;

      const cards = document.querySelectorAll<HTMLElement>('article[data-story-index]');
      let detectedDim: DimensionKey = orderedItems[0].story.dimension;
      let detectedIdx = 0;
      for (const el of cards) {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > 110) {
          const idxAttr = Number(el.getAttribute('data-story-index'));
          const dimAttr = el.getAttribute('data-dimension') as DimensionKey | null;
          if (Number.isFinite(idxAttr)) detectedIdx = idxAttr;
          if (dimAttr) detectedDim = dimAttr;
          break;
        }
      }

      setActiveIndex(detectedIdx);
      saveEditionCursorIndex(edition.id, detectedIdx);
      onProgressUpdate(pct, detectedDim);
    }

    /**
     * 使用 requestAnimationFrame 节流滚动事件。
     */
    function onWindowScroll() {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          syncFeedScrollState();
          ticking = false;
        });
        ticking = true;
      }
    }

    syncFeedScrollState();
    window.addEventListener('scroll', onWindowScroll, { passive: true });
    return () => window.removeEventListener('scroll', onWindowScroll);
  }, [edition.id, onProgressUpdate, orderedItems, viewMode]);

  /**
   * 从全屏沉浸精读页返回卡片列表，并定位到当前刚读到的那张卡片。
   */
  const exitDeckToFeedAtCursor = useCallback(() => {
    const targetStory = orderedItems[activeIndex]?.story;
    onChangeViewMode('feed');
    window.requestAnimationFrame(() => {
      if (targetStory) {
        const cardEl = document.getElementById(`feed-story-${targetStory.id}`);
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: 'instant', block: 'center' });
          return;
        }
      }
      window.scrollTo({ top: savedFeedScrollRef.current, behavior: 'instant' });
    });
  }, [activeIndex, onChangeViewMode, orderedItems]);

  useEffect(() => {
    backHandlerRef.current = () => {
      if (lightboxData) {
        setLightboxData(null);
        return true;
      }
      if (timelineStory) {
        setTimelineStory(null);
        return true;
      }
      if (sourceModal) {
        setSourceModal(null);
        return true;
      }
      if (tocOpen) {
        onSetTocOpen(false);
        return true;
      }
      if (viewMode === 'deck') {
        exitDeckToFeedAtCursor();
        return true;
      }
      return false;
    };
    return () => {
      backHandlerRef.current = null;
    };
  }, [
    backHandlerRef,
    exitDeckToFeedAtCursor,
    lightboxData,
    onSetTocOpen,
    sourceModal,
    timelineStory,
    tocOpen,
    viewMode,
  ]);

  /**
   * 复制指定报道为纯净带出处 Markdown。
   */
  async function handleCopyMarkdown(story: CompiledStory) {
    const md = formatStoryAsMarkdown(edition, story);
    try {
      await navigator.clipboard.writeText(md);
      void triggerLightHaptic();
      showToast('已复制全文 Markdown（含原始出处）');
    } catch {
      showToast('当前环境剪贴板不可用');
    }
  }

  /**
   * 切换剪报收藏状态并触发微振反馈。
   */
  function handleToggleClipWithFeedback(story: CompiledStory) {
    const key = `${edition.id}:${story.id}`;
    const wasClipped = clippings.some((c) => c.key === key);
    void triggerLightHaptic();
    onToggleClipping(story);
    showToast(wasClipped ? '已移除剪报' : '已收入剪报夹');
  }

  /**
   * 从列表卡片或快速目录点选某篇报道，进入全屏沉浸精读页。
   */
  function openStoryInDeck(index: number) {
    if (viewMode === 'feed') {
      savedFeedScrollRef.current = window.scrollY;
    }
    void triggerLightHaptic();
    setActiveIndex(index);
    onChangeViewMode('deck');
  }

  const clippingKeys = useMemo(
    () => new Set(clippings.map((c) => c.key)),
    [clippings]
  );

  const groupedSections = useMemo(() => {
    const groups: { key: DimensionKey; list: OrderedStoryItem[] }[] = [];
    for (const dim of getDimensionOrder(edition.edition_type)) {
      const matching = orderedItems.filter((it) => it.story.dimension === dim);
      if (matching.length > 0) {
        groups.push({ key: dim, list: matching });
      }
    }
    return groups;
  }, [edition.edition_type, orderedItems]);

  return (
    <>
      {viewMode === 'feed' ? (
        <main className="bg-[var(--bg-subtle)] min-h-[70vh] pb-24">
          <div className="max-w-2xl mx-auto space-y-2.5">
            {groupedSections.map((sec) => (
              <section
                key={sec.key}
                id={`dim-${sec.key}`}
                className="scroll-mt-12 bg-[var(--bg-elevated)] border-b border-[var(--border-rule)]"
              >
                <div className="px-4 py-2 bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] flex items-baseline justify-between">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold text-[var(--accent-red)] tracking-wide">
                      {DIMENSION_META[sec.key].cn}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] tracking-widest">
                      {DIMENSION_META[sec.key].en}
                    </span>
                  </div>
                  <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                    {sec.list.length} 篇
                  </span>
                </div>

                <div>
                  {sec.list.map((item) => {
                    const storyKey = `${edition.id}:${item.story.id}`;
                    return (
                      <StoryFeedCard
                        key={item.story.id}
                        item={item}
                        isRead={readSet.has(storyKey)}
                        isClipped={clippingKeys.has(storyKey)}
                        onOpenDeckAt={openStoryInDeck}
                        onAutoMarkRead={onMarkRead}
                        onToggleClipping={handleToggleClipWithFeedback}
                        onOpenSources={(headline, refs) =>
                          setSourceModal({ headline, refs })
                        }
                        onOpenTimeline={(st) => setTimelineStory(st)}
                      />
                    );
                  })}
                </div>
              </section>
            ))}

            <div className="px-4 pb-4">
              <EditionColophonFooter edition={edition} />
            </div>
          </div>
        </main>
      ) : (
        <StoryDeckReader
          edition={edition}
          items={orderedItems}
          activeIndex={activeIndex}
          clippingKeys={clippingKeys}
          onChangeIndex={setActiveIndex}
          onExitToFeed={exitDeckToFeedAtCursor}
          onOpenToc={() => onSetTocOpen(true)}
          onToggleClipping={handleToggleClipWithFeedback}
          onCopyMarkdown={(st) => void handleCopyMarkdown(st)}
          onOpenSources={(headline, refs) => setSourceModal({ headline, refs })}
          onOpenTimeline={(st) => setTimelineStory(st)}
          onOpenLightbox={(headline, visualHtml) =>
            setLightboxData({ headline, visualHtml })
          }
          onShowToast={showToast}
        />
      )}

      <FloatingTocDrawer
        edition={edition}
        items={orderedItems}
        activeIndex={activeIndex}
        readSet={readSet}
        isOpen={tocOpen}
        onClose={() => onSetTocOpen(false)}
        onSelectStoryIndex={openStoryInDeck}
      />

      {toastMsg && (
        <div className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[var(--text-ink)] text-[var(--bg-paper)] text-xs font-medium shadow-lg whitespace-nowrap">
          {toastMsg}
        </div>
      )}

      {sourceModal && (
        <SourceAttributionModal
          headline={sourceModal.headline}
          refs={sourceModal.refs}
          onClose={() => setSourceModal(null)}
        />
      )}

      {timelineStory && (
        <TimelineHistoryModal
          conn={conn}
          currentEditionId={edition.id}
          story={timelineStory}
          onClose={() => setTimelineStory(null)}
          onJumpToStory={onJumpCrossEditionStory}
        />
      )}

      {lightboxData && (
        <VisualLightboxModal
          headline={lightboxData.headline}
          visualHtml={lightboxData.visualHtml}
          onClose={() => setLightboxData(null)}
        />
      )}
    </>
  );
}
