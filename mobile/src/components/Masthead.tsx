/**
 * 极简单行顶部频道与未读/已读过滤栏组件。
 *
 * 彻底剔除冗余的早晚报切换与手机端 PDF 下载入口，全程仅占 44px 单行高度：
 * 1. 左侧至中部：横向滑动频道条（默认「精选」按含金量全局降序，右侧按需筛选四大板块）。
 * 2. 右侧：一键切换「未读 N / 已读 N」（默认严格只推未读信封，杜绝已读干扰）与轻量同步图标。
 */

import { useEffect } from 'react';
import type {
  ChannelFilter,
  DimensionKey,
  NewspaperEdition,
  ReadStatusFilter,
} from '../types';
import { DIMENSION_META, getDimensionOrder } from '../types';
import { RefreshIcon } from './Icons';

interface MastheadProps {
  edition: NewspaperEdition | null;
  refreshing: boolean;
  activeChannel: ChannelFilter;
  readFilter: ReadStatusFilter;
  unreadCount: number;
  readCount: number;
  onRefreshLatest: () => void;
  onSelectChannel: (channel: ChannelFilter) => void;
  onToggleReadFilter: () => void;
}

/**
 * 返回频道过滤项的中文短名称（供顶栏与信封眉标共用）。
 */
export function getChannelLabel(channel: ChannelFilter): string {
  if (channel === 'all') return '精选';
  return DIMENSION_META[channel].shortCn;
}

/**
 * 渲染极简无噪音的单行频道与未读过滤顶栏。
 */
export function Masthead({
  edition,
  refreshing,
  activeChannel,
  readFilter,
  unreadCount,
  readCount,
  onRefreshLatest,
  onSelectChannel,
  onToggleReadFilter,
}: MastheadProps) {
  useEffect(() => {
    const el = document.getElementById(`reel-channel-tab-${activeChannel}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeChannel]);

  const channelTabs: { key: ChannelFilter; label: string }[] = [];
  if (edition) {
    channelTabs.push({ key: 'all', label: '精选' });
    for (const key of getDimensionOrder(edition.edition_type)) {
      if (key === 'headline') continue;
      if (edition.stories.some((s) => s.dimension === key)) {
        channelTabs.push({
          key: key as DimensionKey,
          label: DIMENSION_META[key].shortCn,
        });
      }
    }
  }

  return (
    <header className="pt-[env(safe-area-inset-top)] bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] shrink-0 z-20">
      <div className="max-w-2xl mx-auto h-11 px-3 flex items-center gap-2">
        {edition ? (
          <nav
            aria-label="频道与板块筛选"
            className="flex-1 min-w-0 flex items-center gap-4 overflow-x-auto no-scrollbar text-xs"
          >
            {channelTabs.map((tab) => {
              const isActive = tab.key === activeChannel;
              return (
                <button
                  key={tab.key}
                  id={`reel-channel-tab-${tab.key}`}
                  data-testid={`channel-tab-${tab.key}`}
                  type="button"
                  onClick={() => onSelectChannel(tab.key)}
                  className={`relative h-11 shrink-0 flex items-center whitespace-nowrap transition-colors ${
                    isActive
                      ? 'font-bold text-[var(--text-ink)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent-red)]" />
                  )}
                </button>
              );
            })}
          </nav>
        ) : (
          <span className="flex-1 newspaper-serif text-base font-bold text-[var(--text-ink)]">
            AI观察
          </span>
        )}

        {/* 右侧：未读/已读过滤切换胶囊 + 极简同步按钮 */}
        <div className="flex items-center gap-1.5 pl-1.5 border-l border-[var(--border-hairline)] shrink-0">
          {edition && (
            <button
              type="button"
              data-testid="read-filter-toggle"
              onClick={onToggleReadFilter}
              className={`tabular-nums min-h-[28px] px-2 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                readFilter === 'unread'
                  ? 'bg-[var(--accent-red-soft)] text-[var(--accent-red)]'
                  : 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
              }`}
            >
              {readFilter === 'unread' ? `未读 ${unreadCount}` : `已读 ${readCount}`}
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefreshLatest}
            aria-label="同步最新当期报纸"
            className="min-h-[34px] w-7 flex items-center justify-center text-[var(--text-muted)] disabled:opacity-40"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
    </header>
  );
}
