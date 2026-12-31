/**
 * 抖音风格极简单行顶部频道条组件。
 *
 * 全程仅占 44px 单行高度，绝不侵占信封卡片视口：
 * 1. 左侧轻量「早报 / 晚报」文字切换。
 * 2. 中间横向滑动频道条：默认「精选」（全刊按含金量全局降序），右侧提供四大板块按需筛选。
 * 3. 右侧克制「PDF」入口与刷新图标。
 */

import { useEffect } from 'react';
import { Browser } from '@capacitor/browser';
import type {
  ChannelFilter,
  ConnectionSettings,
  DimensionKey,
  EditionSummary,
  NewspaperEdition,
} from '../types';
import { DIMENSION_META, getDimensionOrder } from '../types';
import { buildEditionPdfUrl } from '../services/api';
import { RefreshIcon } from './Icons';

interface MastheadProps {
  edition: NewspaperEdition | null;
  counterpartEdition: EditionSummary | null;
  conn: ConnectionSettings;
  refreshing: boolean;
  activeChannel: ChannelFilter;
  onSelectEdition: (editionId: string) => void;
  onRefreshLatest: () => void;
  onSelectChannel: (channel: ChannelFilter) => void;
}

/**
 * 返回频道过滤项的中文短名称（供顶栏与信封眉标共用）。
 */
export function getChannelLabel(channel: ChannelFilter): string {
  if (channel === 'all') return '精选';
  return DIMENSION_META[channel].shortCn;
}

/**
 * 渲染极简单行早晚刊与含金量频道筛选顶栏。
 */
export function Masthead({
  edition,
  counterpartEdition,
  conn,
  refreshing,
  activeChannel,
  onSelectEdition,
  onRefreshLatest,
  onSelectChannel,
}: MastheadProps) {
  useEffect(() => {
    const el = document.getElementById(`reel-channel-tab-${activeChannel}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeChannel]);

  /**
   * 调用系统浏览器或下载器打开当期 A4 印刷版 PDF。
   */
  async function handleOpenPdf() {
    if (!edition) return;
    await Browser.open({ url: buildEditionPdfUrl(conn, edition.id) });
  }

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

  const isMorning = edition?.edition_type !== 'evening';

  return (
    <header className="pt-[env(safe-area-inset-top)] bg-[var(--bg-paper)] border-b border-[var(--border-hairline)] shrink-0 z-20">
      <div className="max-w-2xl mx-auto h-11 px-3 flex items-center gap-2">
        {/* 左侧：早报 / 晚报极简切换 */}
        {edition ? (
          <div className="flex items-center gap-1.5 pr-2 border-r border-[var(--border-hairline)] shrink-0 text-xs">
            <button
              type="button"
              onClick={() => {
                if (!isMorning && counterpartEdition) {
                  onSelectEdition(counterpartEdition.id);
                }
              }}
              className={`min-h-[34px] whitespace-nowrap transition-colors ${
                isMorning
                  ? 'font-bold text-[var(--accent-red)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              早报
            </button>
            <span className="text-[var(--border-rule)]">/</span>
            <button
              type="button"
              onClick={() => {
                if (isMorning && counterpartEdition) {
                  onSelectEdition(counterpartEdition.id);
                }
              }}
              className={`min-h-[34px] whitespace-nowrap transition-colors ${
                !isMorning
                  ? 'font-bold text-[var(--accent-red)]'
                  : 'text-[var(--text-muted)]'
              }`}
            >
              晚报
            </button>
          </div>
        ) : (
          <span className="newspaper-serif text-base font-bold text-[var(--text-ink)] shrink-0">
            AI观察
          </span>
        )}

        {/* 中部：精选（全局含金量降序）+ 四大板块横向频道筛选条 */}
        <nav
          aria-label="频道与板块筛选"
          className="flex-1 min-w-0 flex items-center gap-3.5 overflow-x-auto no-scrollbar text-xs"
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

        {/* 右侧：克制 PDF 与同步按钮 */}
        <div className="flex items-center gap-1 pl-1.5 border-l border-[var(--border-hairline)] shrink-0">
          {edition && (
            <button
              type="button"
              onClick={handleOpenPdf}
              className="min-h-[34px] px-1.5 text-xs font-semibold text-[var(--accent-red)] whitespace-nowrap active:opacity-70"
            >
              PDF
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={onRefreshLatest}
            aria-label="刷新最新期刊"
            className="min-h-[34px] w-7 flex items-center justify-center text-[var(--text-muted)] disabled:opacity-40"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
    </header>
  );
}
