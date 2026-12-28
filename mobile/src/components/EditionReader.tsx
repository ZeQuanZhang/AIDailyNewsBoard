/**
 * 纸媒双层卡片阅读引擎组件（Tab 1：今日读报）。
 *
 * 统筹协调：
 * 1. 外层「高干货导读卡片流（feed）」与内层「左右翻牌精读舱（deck）」无缝切换及游标同步。
 * 2. 右下角常驻拇指悬浮快速目录抽屉（FloatingTocDrawer）及自动已读追踪。
 * 3. 多源出处抽屉、跨期历史脉络抽屉、全屏宽幅图表检视层及安卓侧滑返回逐层消费栈。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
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
 * 渲染支持「外层导读卡片流 + 内层左右翻牌精读舱 + 悬浮快速目录」的双层阅读器。
 */
export function EditionReader({
  edition,
  conn,
  viewMode,
  onChangeViewMode,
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
  const [tocOpen, setTocOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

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
   * 展示底部轻量反馈提示条。
   */
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, 2200);
  }, []);

  // 切换早报/晚报或不同期数时，恢复该期上次读到的卡片索引游标
  useEffect(() => {
    const saved = loadEditionCursorIndex(edition.id);
    const clamped = Math.min(Math.max(0, saved), Math.max(0, orderedItems.length - 1));
    setActiveIndex(clamped);
    if (viewMode === 'feed') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [edition.id, orderedItems.length]);

  // 跨视图（如信源分布穿透、往期检索或历史脉络）精确指定报道 ID 时，直接打开对应翻牌精读卡
  useEffect(() => {
    if (!focusStoryId || orderedItems.length === 0) return;
    const hit = orderedItems.find((it) => it.story.id === focusStoryId);
    if (hit) {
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

  // 在翻牌精读舱中每翻到一张新卡片，自动持久化游标、标记已读并同步顶部进度线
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

  // 在外层导读卡片流中监听纵向滚动，驱动顶部进度红线、吸顶象限 Scroll-Spy 高亮与当前卡片游标
  useEffect(() => {
    if (viewMode !== 'feed' || orderedItems.length === 0) return;
    let ticking = false;

    /**
     * 根据当前窗口滚动位置计算阅读进度百分比与视口顶端所在的板块象限。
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
        if (rect.bottom > 135) {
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
     * 使用 requestAnimationFrame 节流滚动监听。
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
   * 从内层翻牌精读舱退回外层导读卡片流，并自动将页面平滑定位到刚才翻到的那张卡片。
   */
  const exitDeckToFeedAtCursor = useCallback(() => {
    onChangeViewMode('feed');
    const targetStory = orderedItems[activeIndex]?.story;
    if (!targetStory) return;
    window.setTimeout(() => {
      const cardEl = document.getElementById(`feed-story-${targetStory.id}`);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 55);
  }, [activeIndex, onChangeViewMode, orderedItems]);

  // 向顶层 App 注册安卓侧滑返回消费栈：弹窗 -> 悬浮目录 -> 翻牌舱退回卡片流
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
        setTocOpen(false);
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
    sourceModal,
    timelineStory,
    tocOpen,
    viewMode,
  ]);

  /**
   * 复制指定报道为纯净带出处 Markdown 并弹出提示。
   */
  async function handleCopyMarkdown(story: CompiledStory) {
    const md = formatStoryAsMarkdown(edition, story);
    try {
      await navigator.clipboard.writeText(md);
      void triggerLightHaptic();
      showToast('已复制单篇纯净 Markdown（含原始信源链接）');
    } catch {
      showToast('当前环境剪贴板权限不可用');
    }
  }

  /**
   * 切换剪报收藏并触发微振反馈。
   */
  function handleToggleClipWithFeedback(story: CompiledStory) {
    const key = `${edition.id}:${story.id}`;
    const wasClipped = clippings.some((c) => c.key === key);
    void triggerLightHaptic();
    onToggleClipping(story);
    showToast(wasClipped ? '已从剪报夹移除' : '已收入个人剪报夹');
  }

  /**
   * 从外层卡片点击进入翻牌精读舱指定序号。
   */
  function openDeckAtIndex(index: number) {
    void triggerLightHaptic();
    setActiveIndex(index);
    onChangeViewMode('deck');
  }

  /**
   * 从悬浮快速目录抽屉选中某篇报道：若在卡片流则平滑滚至该卡或直接打开精读舱。
   */
  function handleSelectFromToc(index: number) {
    setActiveIndex(index);
    const target = orderedItems[index];
    if (!target) return;
    onMarkRead(target.story.id);
    if (viewMode === 'deck') {
      return;
    }
    const el = document.getElementById(`feed-story-${target.story.id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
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
        <main className="bg-[var(--bg-subtle)] min-h-[70vh]">
          <div className="max-w-2xl mx-auto px-3.5 pt-3 pb-28 space-y-5">
            {groupedSections.map((sec) => (
              <section key={sec.key} id={`dim-${sec.key}`} className="scroll-mt-14 space-y-2.5">
                <div className="pt-1 flex items-baseline justify-between">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-bold text-[var(--accent-red)] tracking-wide">
                      ■ {DIMENSION_META[sec.key].cn}
                    </span>
                    <span className="text-[10.5px] text-[var(--text-muted)] tracking-widest">
                      {DIMENSION_META[sec.key].en}
                    </span>
                  </div>
                  <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                    共 {sec.list.length} 篇
                  </span>
                </div>

                <div className="space-y-3">
                  {sec.list.map((item) => {
                    const storyKey = `${edition.id}:${item.story.id}`;
                    return (
                      <StoryFeedCard
                        key={item.story.id}
                        item={item}
                        isRead={readSet.has(storyKey)}
                        isClipped={clippingKeys.has(storyKey)}
                        isCurrentCursor={item.index === activeIndex}
                        onOpenDeckAt={openDeckAtIndex}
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

            <EditionColophonFooter edition={edition} />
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
          onOpenToc={() => setTocOpen(true)}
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
        showFloatingPill={viewMode === 'feed'}
        isOpen={tocOpen}
        onOpen={() => setTocOpen(true)}
        onClose={() => setTocOpen(false)}
        onSelectStoryIndex={handleSelectFromToc}
      />

      {toastMsg && (
        <div className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[var(--text-ink)] text-[var(--bg-paper)] text-xs font-medium shadow-lg whitespace-nowrap">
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
