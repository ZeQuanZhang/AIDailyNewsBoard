/**
 * 抖音式全屏刷报协调容器组件（Tab 1：读报）。
 *
 * 统筹协调：
 * 1. 有序报道数组、当前阅读篇号游标持久化、自动已读标记及顶栏板块空降跳转。
 * 2. DouyinReelReader（全屏上下阻尼磁吸切篇）与 FloatingTocDrawer（无级滑杆全局目录）。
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
  SourceRef,
} from '../types';
import { buildOrderedEditionStories } from '../types';
import {
  formatStoryAsMarkdown,
  loadEditionCursorIndex,
  saveEditionCursorIndex,
} from '../services/offlineStore';
import { triggerLightHaptic } from '../services/nativeBridge';
import { DouyinReelReader } from './DouyinReelReader';
import { FloatingTocDrawer } from './FloatingTocDrawer';
import {
  SourceAttributionModal,
  TimelineHistoryModal,
  VisualLightboxModal,
} from './StoryModals';

interface EditionReaderProps {
  edition: NewspaperEdition;
  conn: ConnectionSettings;
  tocOpen: boolean;
  onSetTocOpen: (open: boolean) => void;
  readSet: Set<string>;
  clippings: BookmarkedClipping[];
  focusStoryId: string;
  onClearFocusStory: () => void;
  jumpDimensionSignal: { dim: DimensionKey; seq: number } | null;
  onRefreshLatest: () => void;
  onMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onJumpCrossEditionStory: (editionId: string, storyId: string) => void;
  onProgressUpdate: (pct: number, activeDim: DimensionKey) => void;
  backHandlerRef: MutableRefObject<(() => boolean) | null>;
}

/**
 * 渲染单屏沉浸抖音式刷报主视图与按需弹出的底部抽屉集合。
 */
export function EditionReader({
  edition,
  conn,
  tocOpen,
  onSetTocOpen,
  readSet,
  clippings,
  focusStoryId,
  onClearFocusStory,
  jumpDimensionSignal,
  onRefreshLatest,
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

  // 切换早报/晚报或不同期数时恢复该期上次读到的精确篇号
  useEffect(() => {
    const saved = loadEditionCursorIndex(edition.id);
    const clamped = Math.min(Math.max(0, saved), Math.max(0, orderedItems.length - 1));
    setActiveIndex(clamped);
  }, [edition.id, orderedItems.length]);

  // 跨视图（信源分布、往期全文搜索、剪报夹、历史脉络）精确跳至指定报道 ID
  useEffect(() => {
    if (!focusStoryId || orderedItems.length === 0) return;
    const hit = orderedItems.find((it) => it.story.id === focusStoryId);
    if (hit) {
      setActiveIndex(hit.index);
      saveEditionCursorIndex(edition.id, hit.index);
    }
    onClearFocusStory();
  }, [edition.id, focusStoryId, onClearFocusStory, orderedItems]);

  // 响应顶部单行频道栏点击，直接空降到目标板块的第 1 篇报道
  useEffect(() => {
    if (!jumpDimensionSignal || orderedItems.length === 0) return;
    const hit = orderedItems.find((it) => it.story.dimension === jumpDimensionSignal.dim);
    if (hit) {
      void triggerLightHaptic();
      setActiveIndex(hit.index);
    }
  }, [jumpDimensionSignal, orderedItems]);

  // 每刷入一篇新报道，自动持久化游标、静默标记已读并同步底部 2px 全刊进度细线与顶栏板块高亮
  useEffect(() => {
    if (orderedItems.length === 0) return;
    const clamped = Math.min(Math.max(0, activeIndex), orderedItems.length - 1);
    const cur = orderedItems[clamped];
    if (!cur) return;
    saveEditionCursorIndex(edition.id, clamped);
    onMarkRead(cur.story.id);
    const pct = ((clamped + 1) / orderedItems.length) * 100;
    onProgressUpdate(pct, cur.story.dimension);
  }, [activeIndex, edition.id, onMarkRead, onProgressUpdate, orderedItems]);

  // 注册安卓侧滑返回栈：优先关闭全屏图表/历史脉络/信源抽屉，再关闭目录抽屉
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
      return false;
    };
    return () => {
      backHandlerRef.current = null;
    };
  }, [backHandlerRef, lightboxData, onSetTocOpen, sourceModal, timelineStory, tocOpen]);

  /**
   * 复制单篇报道为纯净带出处 Markdown。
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
   * 切换剪报收藏状态并触发轻触微振。
   */
  function handleToggleClipWithFeedback(story: CompiledStory) {
    const key = `${edition.id}:${story.id}`;
    const wasClipped = clippings.some((c) => c.key === key);
    void triggerLightHaptic();
    onToggleClipping(story);
    showToast(wasClipped ? '已移除剪报' : '已收入剪报夹');
  }

  const clippingKeys = useMemo(
    () => new Set(clippings.map((c) => c.key)),
    [clippings]
  );

  return (
    <>
      <DouyinReelReader
        edition={edition}
        items={orderedItems}
        activeIndex={activeIndex}
        clippingKeys={clippingKeys}
        onChangeIndex={setActiveIndex}
        onRefreshLatest={onRefreshLatest}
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

      <FloatingTocDrawer
        edition={edition}
        items={orderedItems}
        activeIndex={activeIndex}
        readSet={readSet}
        isOpen={tocOpen}
        onClose={() => onSetTocOpen(false)}
        onSelectStoryIndex={(idx) => setActiveIndex(idx)}
      />

      {toastMsg && (
        <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[var(--text-ink)] text-[var(--bg-paper)] text-xs font-medium shadow-lg whitespace-nowrap">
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
