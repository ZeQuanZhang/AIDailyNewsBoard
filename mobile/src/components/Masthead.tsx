/**
 * 精炼报刊报头、顶部 2px 阅读进度红线与吸顶四象限+固定目录导航条组件。
 *
 * 采用严肃媒体克制双行报头：
 * 1. 首行左侧展示刊名与「早报 / 晚报」分段胶囊切换器，右侧仅保留轻量无压迫感的 PDF 与刷新入口。
 * 2. 吸顶导航条左侧为横向滚动的五大象限高亮标签，最右端固定「≡ 目录」按钮，彻底根治悬浮块遮挡正文标题问题。
 */

import { useEffect } from 'react';
import { Browser } from '@capacitor/browser';
import type {
  ConnectionSettings,
  DimensionKey,
  EditionSummary,
  NewspaperEdition,
  ReaderEntryMode,
} from '../types';
import { DIMENSION_META, getDimensionOrder } from '../types';
import { buildEditionPdfUrl } from '../services/api';
import { RefreshIcon, TocListIcon } from './Icons';

interface MastheadProps {
  edition: NewspaperEdition | null;
  counterpartEdition: EditionSummary | null;
  conn: ConnectionSettings;
  isOfflineMode: boolean;
  refreshing: boolean;
  viewMode: ReaderEntryMode;
  progressPct: number;
  activeDimension: DimensionKey;
  readSet: Set<string>;
  onSelectEdition: (editionId: string) => void;
  onRefreshLatest: () => void;
  onOpenToc: () => void;
  onJumpDimension: (dim: DimensionKey) => void;
}

/**
 * 将长覆盖时间窗口标签精炼为适合手机单行展示的短摘要。
 */
function formatCompactWindow(edition: NewspaperEdition, isOffline: boolean): string {
  const isWeekend =
    edition.window_label.includes('周五') || edition.window_label.includes('周末');
  const spanNote = isWeekend
    ? '跨周末 62h 合刊'
    : edition.edition_type === 'morning'
      ? '隔夜至早八点'
      : '当日 08:00—18:00';
  const base = `${edition.issue_date} · ${spanNote}`;
  return isOffline ? `${base} · 离线` : base;
}

/**
 * 渲染精炼早晚报头与右侧带固定目录入口的吸顶象限栏。
 */
export function Masthead({
  edition,
  counterpartEdition,
  conn,
  isOfflineMode,
  refreshing,
  viewMode,
  progressPct,
  activeDimension,
  readSet,
  onSelectEdition,
  onRefreshLatest,
  onOpenToc,
  onJumpDimension,
}: MastheadProps) {
  // 当滚动触发当前象限变化时，自动将吸顶栏对应标签滚入水平可视区
  useEffect(() => {
    if (viewMode !== 'feed') return;
    const tabEl = document.getElementById(`sticky-dim-tab-${activeDimension}`);
    if (tabEl) {
      tabEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeDimension, viewMode]);

  /**
   * 调用系统浏览器或下载器打开当期原版 A4 印刷级 PDF。
   */
  async function handleOpenPdf() {
    if (!edition) return;
    const url = buildEditionPdfUrl(conn, edition.id);
    await Browser.open({ url });
  }

  if (viewMode === 'deck' && edition) {
    return null;
  }

  const availableDims: { key: DimensionKey; total: number }[] = [];
  let totalRead = 0;
  if (edition) {
    for (const key of getDimensionOrder(edition.edition_type)) {
      const stories = edition.stories.filter((s) => s.dimension === key);
      if (stories.length > 0) {
        totalRead += stories.filter((s) => readSet.has(`${edition.id}:${s.id}`)).length;
        availableDims.push({ key, total: stories.length });
      }
    }
  }

  const isMorning = edition?.edition_type !== 'evening';

  return (
    <>
      <div className="fixed top-[env(safe-area-inset-top)] left-0 right-0 z-30 h-[2px] bg-transparent pointer-events-none">
        <div
          className="h-full bg-[var(--accent-red)] transition-[width] duration-150"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>

      <header className="pt-[env(safe-area-inset-top)] bg-[var(--bg-paper)]">
        <div className="max-w-2xl mx-auto px-4 pt-3 pb-2">
          <div className="border-t-[2.5px] border-[var(--accent-red)] pt-2.5">
            {/* 第一行：左侧大报刊名 + 早晚报切换胶囊；右侧轻量 PDF 与刷新按钮 */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="newspaper-serif text-[23px] font-bold text-[var(--text-ink)] tracking-tight leading-none shrink-0"
                >
                  AI观察
                </button>

                {edition && (
                  <div className="inline-flex items-center border border-[var(--border-rule)] bg-[var(--bg-subtle)] text-xs shrink-0">
                    <span
                      className={`px-2 py-0.5 font-bold whitespace-nowrap ${
                        isMorning
                          ? 'bg-[var(--accent-red)] text-white'
                          : 'text-[var(--text-muted)] cursor-pointer'
                      }`}
                      onClick={() => {
                        if (!isMorning && counterpartEdition) {
                          onSelectEdition(counterpartEdition.id);
                        }
                      }}
                    >
                      早报
                    </span>
                    <span
                      className={`px-2 py-0.5 font-bold whitespace-nowrap ${
                        !isMorning
                          ? 'bg-[var(--accent-red)] text-white'
                          : 'text-[var(--text-muted)] cursor-pointer'
                      }`}
                      onClick={() => {
                        if (isMorning && counterpartEdition) {
                          onSelectEdition(counterpartEdition.id);
                        }
                      }}
                    >
                      晚报
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {edition && (
                  <button
                    type="button"
                    onClick={handleOpenPdf}
                    className="tabular-nums min-h-[34px] px-2 text-xs font-semibold text-[var(--accent-red)] whitespace-nowrap active:opacity-70"
                  >
                    PDF · {edition.page_count}页
                  </button>
                )}
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={onRefreshLatest}
                  aria-label="同步最新期刊"
                  className="min-h-[34px] w-8 flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-40"
                >
                  <RefreshIcon className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* 第二行：单行清爽刊期与全刊已读统计 */}
            {edition && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span className="truncate">{formatCompactWindow(edition, isOfflineMode)}</span>
                <span className="tabular-nums shrink-0">
                  已读 {totalRead} / {edition.story_count}
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 吸顶象限导航条 + 最右端永久固定零遮挡「目录」入口 */}
      {edition && availableDims.length > 0 && (
        <nav
          aria-label="版面维度与全局目录"
          className="sticky top-[env(safe-area-inset-top)] z-20 bg-[var(--bg-paper)]/95 backdrop-blur-xs border-t border-b border-[var(--border-rule)]"
        >
          <div className="max-w-2xl mx-auto flex items-stretch">
            <div className="flex-1 min-w-0 pl-4 pr-2 flex items-center gap-4 overflow-x-auto no-scrollbar text-xs">
              {availableDims.map(({ key, total }) => {
                const isActive = key === activeDimension;
                return (
                  <button
                    key={key}
                    id={`sticky-dim-tab-${key}`}
                    type="button"
                    onClick={() => onJumpDimension(key)}
                    className={`relative min-h-[42px] shrink-0 flex items-center gap-1 whitespace-nowrap ${
                      isActive
                        ? 'text-[var(--accent-red)] font-bold'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    <span>{DIMENSION_META[key].shortCn}</span>
                    <span className="tabular-nums text-[11px] opacity-75">{total}</span>
                    {isActive && (
                      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--accent-red)]" />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenToc}
              className="shrink-0 min-h-[42px] px-3.5 border-l border-[var(--border-hairline)] bg-[var(--bg-paper)] flex items-center gap-1.5 text-xs font-bold text-[var(--text-ink)] whitespace-nowrap active:bg-[var(--bg-subtle)]"
            >
              <TocListIcon className="w-4 h-4 text-[var(--accent-red)]" />
              <span>目录</span>
            </button>
          </div>
        </nav>
      )}
    </>
  );
}
