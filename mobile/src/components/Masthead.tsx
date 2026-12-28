/**
 * 动态早报/晚报报头、顶部 2px 实时阅读进度红线与吸顶联动高亮四象限跳转栏组件。
 *
 * 严格区分《AI观察·早报》（含周一 62h 跨周末合刊标识）与《AI观察·晚报》，
 * 支持一键互切早晚报、下拉/点按同步最新刊、一键切入翻牌精读舱以及滚动实时高亮当前所在板块。
 */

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
import { DeckCardsIcon, RefreshIcon } from './Icons';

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
  onSwitchToDeck: () => void;
  onJumpDimension: (dim: DimensionKey) => void;
}

/**
 * 根据当前期刊类型与时间窗生成顶栏英文报眉标识（区分早报、跨周末早报与晚报）。
 */
function formatMastheadKicker(edition: NewspaperEdition | null, isOffline: boolean): string {
  let base = 'AI OBSERVER · DAILY INTELLIGENCE';
  if (edition) {
    if (edition.edition_type === 'morning') {
      const isWeekendSpan =
        edition.window_label.includes('周五') || edition.window_label.includes('周末');
      base = isWeekendSpan
        ? 'AI OBSERVER · MORNING · 跨周末合刊'
        : 'AI OBSERVER · MORNING EDITION';
    } else {
      base = 'AI OBSERVER · EVENING EDITION';
    }
  }
  return isOffline ? `${base} · 离线缓存` : base;
}

/**
 * 生成早晚报一键互切按钮的清晰文案（同日优先展示「切至同日早/晚报」，跨日展示日期）。
 */
function formatCounterpartLabel(
  current: NewspaperEdition,
  counterpart: EditionSummary
): string {
  const targetName = counterpart.edition_type === 'morning' ? '早报' : '晚报';
  if (counterpart.issue_date === current.issue_date) {
    return `切至同日${targetName}`;
  }
  return `看 ${counterpart.issue_date.slice(5)} ${targetName}`;
}

/**
 * 渲染动态早晚报刊头、顶部阅读进度线与支持 Scroll-Spy 高亮的吸顶板块导航条。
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
  onSwitchToDeck,
  onJumpDimension,
}: MastheadProps) {
  /**
   * 调用系统浏览器或下载器打开当期原版 A4 印刷级 PDF。
   */
  async function handleOpenPdf() {
    if (!edition) return;
    const url = buildEditionPdfUrl(conn, edition.id);
    await Browser.open({ url });
  }

  // 在翻牌精读舱模式下仅保留顶部 2px 进度红线，把全部纵向空间让给单篇卡片阅读舱
  if (viewMode === 'deck' && edition) {
    return (
      <div className="fixed top-[env(safe-area-inset-top)] left-0 right-0 z-40 h-[2px] bg-transparent pointer-events-none">
        <div
          className="h-full bg-[var(--accent-red)] transition-[width] duration-150"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>
    );
  }

  const availableDims: { key: DimensionKey; total: number; read: number }[] = [];
  let totalRead = 0;
  if (edition) {
    for (const key of getDimensionOrder(edition.edition_type)) {
      const stories = edition.stories.filter((s) => s.dimension === key);
      if (stories.length > 0) {
        const readCount = stories.filter((s) => readSet.has(`${edition.id}:${s.id}`)).length;
        totalRead += readCount;
        availableDims.push({ key, total: stories.length, read: readCount });
      }
    }
  }

  return (
    <>
      {/* 顶部 2px 朱砂红全局阅读进度细线 */}
      <div className="fixed top-[env(safe-area-inset-top)] left-0 right-0 z-40 h-[2px] bg-transparent pointer-events-none">
        <div
          className="h-full bg-[var(--accent-red)] transition-[width] duration-150"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>

      <header className="pt-[env(safe-area-inset-top)] bg-[var(--bg-paper)]">
        <div className="max-w-2xl mx-auto px-4 pt-3 pb-2">
          <div className="border-t-[3px] border-[var(--accent-red)] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] tracking-wider font-bold text-[var(--accent-red)] truncate">
                {formatMastheadKicker(edition, isOfflineMode)}
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                {edition && counterpartEdition && (
                  <button
                    type="button"
                    onClick={() => onSelectEdition(counterpartEdition.id)}
                    className="min-h-[36px] px-2.5 text-xs font-semibold text-[var(--text-ink)] bg-[var(--bg-elevated)] border border-[var(--border-rule)] active:bg-[var(--bg-subtle)]"
                  >
                    {formatCounterpartLabel(edition, counterpartEdition)}
                  </button>
                )}
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={onRefreshLatest}
                  aria-label="刷新最新期刊"
                  className="min-h-[36px] px-2.5 text-xs font-medium text-[var(--text-secondary)] bg-[var(--bg-elevated)] border border-[var(--border-rule)] flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshIcon className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>{refreshing ? '同步中' : '刷新'}</span>
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="text-left min-w-0"
              >
                <h1 className="newspaper-serif text-[24px] font-bold text-[var(--text-ink)] tracking-tight leading-tight truncate">
                  {edition ? edition.title : 'AI观察日报'}
                </h1>
              </button>

              {edition && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onSwitchToDeck}
                    className="min-h-[38px] px-2.5 text-xs font-bold text-[var(--accent-red)] bg-[var(--accent-red-soft)] border border-[var(--accent-red)]/50 flex items-center gap-1"
                  >
                    <DeckCardsIcon className="w-3.5 h-3.5" />
                    <span>翻牌连读</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenPdf}
                    className="tabular-nums min-h-[38px] px-2.5 text-xs font-semibold text-[var(--text-ink)] border border-[var(--border-rule)] bg-[var(--bg-elevated)]"
                  >
                    PDF·{edition.page_count}页
                  </button>
                </div>
              )}
            </div>

            {edition && (
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>
                  {edition.issue_date} · {edition.window_label}
                </span>
                <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                  已读 {totalRead} / {edition.story_count} 篇
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 吸顶联动高亮板块导航条（必须作为顶层 sticky 节点才能在全文滚动中全程吸顶） */}
      {edition && availableDims.length > 0 && (
        <nav
          aria-label="版面维度跳转"
          className="sticky top-[env(safe-area-inset-top)] z-20 bg-[var(--bg-paper)]/95 backdrop-blur-xs border-t border-b border-[var(--border-rule)]"
        >
          <div className="max-w-2xl mx-auto px-4 flex items-center gap-4 overflow-x-auto no-scrollbar text-xs">
            {availableDims.map(({ key, total, read }) => {
              const isActive = key === activeDimension;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onJumpDimension(key)}
                  className={`relative min-h-[42px] shrink-0 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    isActive
                      ? 'text-[var(--accent-red)] font-bold'
                      : 'text-[var(--text-secondary)] active:text-[var(--accent-red)]'
                  }`}
                >
                  <span>{DIMENSION_META[key].shortCn}</span>
                  <span className="tabular-nums text-[11px] opacity-80">
                    {read}/{total}
                  </span>
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-[var(--accent-red)]" />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );
}
