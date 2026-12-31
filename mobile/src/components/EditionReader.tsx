/**
 * 抖音式信封刷报协调容器组件（Tab 1：读报）。
 *
 * 统筹协调：
 * 1. 按当前频道（默认「精选」含金量全局降序或单板块筛选）生成有序信封流与游标持久化。
 * 2. DouyinReelReader（全屏任意位置秒划信封流）与 EnvelopeLetterSheet（轻点飞出展开精读信纸）。
 * 3. 仅在实际拆封阅读时打标「已拆封」，保持未展开划过的新闻为未读；并接入小米边缘侧滑返回逐层消费栈。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type {
  BookmarkedClipping,
  ChannelFilter,
  CompiledStory,
  ConnectionSettings,
  NewspaperEdition,
  SourceRef,
} from '../types';
import { buildRankedChannelItems } from '../utils/storyRanking';
import {
  formatStoryAsMarkdown,
  loadEditionCursorIndex,
  saveEditionCursorIndex,
} from '../services/offlineStore';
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
  tocOpen: boolean;
  onSetTocOpen: (open: boolean) => void;
  readSet: Set<string>;
  clippings: BookmarkedClipping[];
  focusStoryId: string;
  onClearFocusStory: () => void;
  onMarkRead: (storyId: string) => void;
  onToggleClipping: (story: CompiledStory) => void;
  onJumpCrossEditionStory: (editionId: string, storyId: string) => void;
  onProgressUpdate: (pct: number) => void;
  backHandlerRef: MutableRefObject<(() => boolean) | null>;
}

/**
 * 渲染抖音式信封刷报流、点击飞出精读信纸与按需弹出的抽屉集合。
 */
export function EditionReader({
  edition,
  conn,
  activeChannel,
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
  const orderedItems = useMemo(
    () => buildRankedChannelItems(edition, activeChannel),
    [edition, activeChannel]
  );
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    activeChannel === 'all' ? loadEditionCursorIndex(edition.id) : 0
  );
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

  /**
   * 展示底部轻量操作提示。
   */
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, 2000);
  }, []);

  // 切换期数或频道时恢复游标（「精选」恢复上次位次，单板块从该版第 1 封起刷）并收起展开页
  useEffect(() => {
    setLetterOpen(false);
    const initial = activeChannel === 'all' ? loadEditionCursorIndex(edition.id) : 0;
    const clamped = Math.min(Math.max(0, initial), Math.max(0, orderedItems.length - 1));
    setActiveIndex(clamped);
  }, [activeChannel, edition.id, orderedItems.length]);

  // 跨视图（信源分布、往期搜索、剪报夹、历史脉络）直达目标报道并自动拆封展开
  useEffect(() => {
    if (!focusStoryId || orderedItems.length === 0) return;
    const hit = orderedItems.find((it) => it.story.id === focusStoryId);
    if (hit) {
      setActiveIndex(hit.index);
      if (activeChannel === 'all') {
        saveEditionCursorIndex(edition.id, hit.index);
      }
      onMarkRead(hit.story.id);
      setLetterOpen(true);
    }
    onClearFocusStory();
  }, [activeChannel, edition.id, focusStoryId, onClearFocusStory, onMarkRead, orderedItems]);

  // 持久化「精选」游标并驱动底部 2px 进度细线
  useEffect(() => {
    if (orderedItems.length === 0) return;
    const clamped = Math.min(Math.max(0, activeIndex), orderedItems.length - 1);
    if (activeChannel === 'all') {
      saveEditionCursorIndex(edition.id, clamped);
    }
    onProgressUpdate(((clamped + 1) / orderedItems.length) * 100);
  }, [activeChannel, activeIndex, edition.id, onProgressUpdate, orderedItems.length]);

  // 注册安卓边缘侧滑返回逐层消费栈：看图 -> 脉络 -> 信源 -> 折回精读信纸 -> 关闭目录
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

  /**
   * 拆封当前信封飞出精读全文，并打标该篇已拆封已读。
   */
  const handleOpenCurrentLetter = useCallback(() => {
    const cur = orderedItems[activeIndex];
    if (!cur) return;
    onMarkRead(cur.story.id);
    setLetterOpen(true);
  }, [activeIndex, onMarkRead, orderedItems]);

  /**
   * 在已展开的精读页末尾点击「直接看下一封」，无缝切到下一篇全文并同步底层信封游标。
   */
  const handleAdvanceNextInLetter = useCallback(() => {
    const nextIdx = activeIndex + 1;
    if (nextIdx >= orderedItems.length) {
      showToast('已读完当前频道全部报道');
      return;
    }
    setActiveIndex(nextIdx);
    onMarkRead(orderedItems[nextIdx].story.id);
  }, [activeIndex, onMarkRead, orderedItems, showToast]);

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

  const safeIndex = Math.min(Math.max(0, activeIndex), Math.max(0, orderedItems.length - 1));
  const currentItem = orderedItems[safeIndex] || null;
  const nextItem = safeIndex < orderedItems.length - 1 ? orderedItems[safeIndex + 1] : null;
  const channelLabel = getChannelLabel(activeChannel);

  return (
    <>
      <DouyinReelReader
        edition={edition}
        items={orderedItems}
        activeIndex={safeIndex}
        channelLabel={channelLabel}
        isLetterOpen={letterOpen}
        readSet={readSet}
        clippingKeys={clippingKeys}
        onChangeIndex={setActiveIndex}
        onOpenLetter={handleOpenCurrentLetter}
        onOpenToc={() => onSetTocOpen(true)}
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
          total={orderedItems.length}
          isClipped={clippingKeys.has(`${edition.id}:${currentItem.story.id}`)}
          closeTriggerRef={letterCloseRef}
          onClosed={() => setLetterOpen(false)}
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
        items={orderedItems}
        activeIndex={safeIndex}
        readSet={readSet}
        isOpen={tocOpen}
        onClose={() => onSetTocOpen(false)}
        onSelectStoryIndex={(idx) => {
          setActiveIndex(idx);
          const picked = orderedItems[idx];
          if (picked) {
            onMarkRead(picked.story.id);
            setLetterOpen(true);
          }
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
