/**
 * 抖音式信封刷报协调容器组件（Tab 1：读报）。
 *
 * 统筹协调：
 * 1. 默认严格只展示「未读」信封（readFilter === 'unread'），正在展开阅读的信封通过 sessionPinnedIds 稳住画面，
 *    收起折回瞬间自动从「未读」队列移除并滑向下一封未读，彻底杜绝已读信封干扰。
 * 2. 支持顶栏一键在「未读 / 已读」队列间切换，支持右侧栏与精读长文双场景一键回到顶部。
 * 3. 完整接入小米边缘侧滑返回逐层消费栈（看图 -> 脉络 -> 信源 -> 折回精读信纸 -> 关闭目录）。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type {
  BookmarkedClipping,
  ChannelFilter,
  CompiledStory,
  ConnectionSettings,
  NewspaperEdition,
  OrderedStoryItem,
  ReadStatusFilter,
  SourceRef,
} from '../types';
import { buildRankedChannelItems } from '../utils/storyRanking';
import { formatStoryAsMarkdown } from '../services/offlineStore';
import { triggerLightHaptic } from '../services/nativeBridge';
import { getChannelLabel } from './Masthead';
import { DouyinReelReader } from './DouyinReelReader';
import { EnvelopeLetterSheet } from './EnvelopeLetterSheet';
import { FloatingTocDrawer } from './FloatingTocDrawer';
import {
  SourceAttributionModal,
  TimelineHistoryModal,
  VisualLightboxModal,
} from './StoryModals';

interface EditionReaderProps {
  edition: NewspaperEdition;
  conn: ConnectionSettings;
  activeChannel: ChannelFilter;
  readFilter: ReadStatusFilter;
  tocOpen: boolean;
  onSetTocOpen: (open: boolean) => void;
  onToggleReadFilter: () => void;
  onResetChannelAll: () => void;
  readSet: Set<string>;
  clippings: BookmarkedClipping[];
  focusStoryId: string;
  onClearFocusStory: () => void;
  onMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onJumpCrossEditionStory: (editionId: string, storyId: string) => void;
  backHandlerRef: MutableRefObject<(() => boolean) | null>;
}

/**
 * 渲染纯未读优先的抖音式信封刷报流、点击飞出精读信纸与底部抽屉集合。
 */
export function EditionReader({
  edition,
  conn,
  activeChannel,
  readFilter,
  tocOpen,
  onSetTocOpen,
  onToggleReadFilter,
  onResetChannelAll,
  readSet,
  clippings,
  focusStoryId,
  onClearFocusStory,
  onMarkRead,
  onToggleClipping,
  onJumpCrossEditionStory,
  backHandlerRef,
}: EditionReaderProps) {
  const allChannelItems = useMemo(
    () => buildRankedChannelItems(edition, activeChannel),
    [edition, activeChannel]
  );

  // 记录本次拆封会话期间临时驻留的报道 ID，确保阅读中途列表不抽动，收起瞬间自动移出未读流
  const [sessionPinnedIds, setSessionPinnedIds] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [letterOpen, setLetterOpen] = useState(false);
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

  const letterCloseRef = useRef<(() => void) | null>(null);

  const { visibleItems, oppositeCount } = useMemo(() => {
    let unreadTotal = 0;
    let readTotal = 0;
    const filtered: CompiledStory[] = [];

    for (const { story } of allChannelItems) {
      const isRead = readSet.has(`${edition.id}:${story.id}`);
      if (isRead) {
        readTotal += 1;
      } else {
        unreadTotal += 1;
      }
      const isPinned = sessionPinnedIds.has(story.id);
      if (readFilter === 'unread') {
        if (!isRead || isPinned) filtered.push(story);
      } else if (isRead || isPinned) {
        filtered.push(story);
      }
    }

    const reindexed: OrderedStoryItem[] = filtered.map((story, idx) => ({
      story,
      index: idx,
      serial: String(idx + 1).padStart(2, '0'),
    }));

    return {
      visibleItems: reindexed,
      oppositeCount: readFilter === 'unread' ? readTotal : unreadTotal,
    };
  }, [allChannelItems, edition.id, readFilter, readSet, sessionPinnedIds]);

  /**
   * 展示底部轻量操作提示。
   */
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, 2000);
  }, []);

  // 切换期数、频道或未读/已读视图时，回到该队列第 1 封并清理会话驻留锁
  useEffect(() => {
    setLetterOpen(false);
    setSessionPinnedIds(new Set());
    setActiveIndex(0);
  }, [activeChannel, edition.id, readFilter]);

  // 跨视图（信源分布、往期搜索、剪报夹、历史脉络）直达目标报道并立即拆封展开
  useEffect(() => {
    if (!focusStoryId || allChannelItems.length === 0) return;
    const exists = allChannelItems.some((it) => it.story.id === focusStoryId);
    if (exists) {
      setSessionPinnedIds(new Set([focusStoryId]));
      onMarkRead(focusStoryId);
      setLetterOpen(true);
    }
    onClearFocusStory();
  }, [allChannelItems, focusStoryId, onClearFocusStory, onMarkRead]);

  // 当通过 focusStoryId 或目录选定带 sessionPinnedIds 的目标稿件时，自动对齐其当前可见索引
  useEffect(() => {
    if (!letterOpen || sessionPinnedIds.size !== 1) return;
    const targetId = Array.from(sessionPinnedIds)[0];
    const idx = visibleItems.findIndex((it) => it.story.id === targetId);
    if (idx >= 0 && idx !== activeIndex) {
      setActiveIndex(idx);
    }
  }, [activeIndex, letterOpen, sessionPinnedIds, visibleItems]);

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
      if (letterOpen) {
        if (letterCloseRef.current) {
          letterCloseRef.current();
        } else {
          setLetterOpen(false);
          setSessionPinnedIds(new Set());
        }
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
  }, [backHandlerRef, letterOpen, lightboxData, onSetTocOpen, sourceModal, timelineStory, tocOpen]);

  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, visibleItems.length - 1));

  /**
   * 拆封当前信封飞出精读全文，暂锁队列位置并记录已读。
   */
  const handleOpenCurrentLetter = useCallback(() => {
    const cur = visibleItems[safeIndex];
    if (!cur) return;
    setSessionPinnedIds((prev) => {
      const next = new Set(prev);
      next.add(cur.story.id);
      return next;
    });
    onMarkRead(cur.story.id);
    setLetterOpen(true);
  }, [onMarkRead, safeIndex, visibleItems]);

  /**
   * 收起精读信纸完成瞬间：在「未读」模式下自动移除本次已读信封，并将游标平滑衔接至紧随其后的下一封未读。
   */
  const handleLetterClosed = useCallback(() => {
    if (readFilter === 'unread' && sessionPinnedIds.size > 0) {
      let removedBefore = 0;
      for (let i = 0; i < safeIndex; i += 1) {
        const item = visibleItems[i];
        if (item && readSet.has(`${edition.id}:${item.story.id}`)) {
          removedBefore += 1;
        }
      }
      const nextRemaining = visibleItems.filter(
        (it) => !readSet.has(`${edition.id}:${it.story.id}`)
      ).length;
      const nextIdx = Math.min(
        Math.max(0, safeIndex - removedBefore),
        Math.max(0, nextRemaining - 1)
      );
      setSessionPinnedIds(new Set());
      setLetterOpen(false);
      setActiveIndex(nextIdx);
      return;
    }
    setSessionPinnedIds(new Set());
    setLetterOpen(false);
  }, [edition.id, readFilter, readSet, safeIndex, sessionPinnedIds.size, visibleItems]);

  /**
   * 在已展开的精读页末尾点击「直接看下一封」，无缝切入下一封未读正文并纳入会话驻留集合。
   */
  const handleAdvanceNextInLetter = useCallback(() => {
    const nextIdx = safeIndex + 1;
    if (nextIdx >= visibleItems.length) {
      showToast('已读完当前队列最后一封');
      return;
    }
    const target = visibleItems[nextIdx];
    setSessionPinnedIds((prev) => {
      const next = new Set(prev);
      next.add(target.story.id);
      return next;
    });
    onMarkRead(target.story.id);
    setActiveIndex(nextIdx);
  }, [onMarkRead, safeIndex, showToast, visibleItems]);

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

  const currentItem = visibleItems[safeIndex] || null;
  const nextItem = safeIndex < visibleItems.length - 1 ? visibleItems[safeIndex + 1] : null;
  const channelLabel = getChannelLabel(activeChannel);
  const currentInAllIdx = currentItem
    ? Math.max(0, allChannelItems.findIndex((it) => it.story.id === currentItem.story.id))
    : 0;

  return (
    <>
      <DouyinReelReader
        edition={edition}
        items={visibleItems}
        activeIndex={safeIndex}
        channelLabel={channelLabel}
        isAllChannel={activeChannel === 'all'}
        readFilter={readFilter}
        oppositeCount={oppositeCount}
        isLetterOpen={letterOpen}
        readSet={readSet}
        clippingKeys={clippingKeys}
        onChangeIndex={setActiveIndex}
        onOpenLetter={handleOpenCurrentLetter}
        onOpenToc={() => onSetTocOpen(true)}
        onToggleReadFilter={onToggleReadFilter}
        onResetChannelAll={onResetChannelAll}
        onToggleClipping={handleToggleClipWithFeedback}
        onCopyMarkdown={(st) => void handleCopyMarkdown(st)}
        onOpenSources={(headline, refs) => setSourceModal({ headline, refs })}
        onOpenTimeline={(st) => setTimelineStory(st)}
        onShowToast={showToast}
      />

      {letterOpen && currentItem && (
        <EnvelopeLetterSheet
          edition={edition}
          item={currentItem}
          nextItem={nextItem}
          total={visibleItems.length}
          isClipped={clippingKeys.has(`${edition.id}:${currentItem.story.id}`)}
          closeTriggerRef={letterCloseRef}
          onClosed={handleLetterClosed}
          onAdvanceNext={handleAdvanceNextInLetter}
          onToggleClipping={handleToggleClipWithFeedback}
          onCopyMarkdown={(st) => void handleCopyMarkdown(st)}
          onOpenSources={(headline, refs) => setSourceModal({ headline, refs })}
          onOpenTimeline={(st) => setTimelineStory(st)}
          onOpenLightbox={(headline, visualHtml) =>
            setLightboxData({ headline, visualHtml })
          }
        />
      )}

      <FloatingTocDrawer
        edition={edition}
        items={allChannelItems}
        activeIndex={currentInAllIdx}
        readSet={readSet}
        isOpen={tocOpen}
        onClose={() => onSetTocOpen(false)}
        onSelectStoryIndex={(idxInAll) => {
          const picked = allChannelItems[idxInAll];
          if (!picked) return;
          setSessionPinnedIds(new Set([picked.story.id]));
          onMarkRead(picked.story.id);
          setLetterOpen(true);
        }}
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
