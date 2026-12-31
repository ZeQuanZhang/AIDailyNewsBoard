/**
 * 抖音式刷报流中的单封「报刊情报信封」封面组件。
 *
 * 严格锁定一屏视口且零内部滚动条：
 * 1. 顶部采用报刊折口细线与朱砂红 ✦ 封蜡印记，呼应几何 AI 星芒品牌语言。
 * 2. 正面仅呈现编号/板块/重磅与图表徽章、衬线大标题、2-4 行精炼导语与信源字数提示，2 秒扫完决定拆不拆封。
 * 3. 轻点信封任意区域触发飞出拆封展开全文；任意位置上下轻滑即 120fps 直接切下一封，无需翻到底部。
 */

import type { NewspaperEdition, OrderedStoryItem } from '../types';
import {
  DIMENSION_META,
  cleanStoryDateline,
  detectVisualBadgeLabel,
} from '../types';
import {
  extractStoryBrief,
  formatStoryReadMeta,
  isRollingReleaseStory,
} from '../utils/storyRanking';
import { EnvelopeOpenIcon } from './Icons';

interface EnvelopeCardSlideProps {
  edition: NewspaperEdition;
  item: OrderedStoryItem;
  nextItem: OrderedStoryItem | null;
  total: number;
  channelLabel: string;
  isOpened: boolean;
  interactive?: boolean;
  onOpenEnvelope?: () => void;
}

/**
 * 渲染一屏锁定、零内部滚动的报刊信封情报卡。
 */
export function EnvelopeCardSlide({
  edition,
  item,
  nextItem,
  total,
  channelLabel,
  isOpened,
  interactive = false,
  onOpenEnvelope,
}: EnvelopeCardSlideProps) {
  const { story, serial } = item;
  const brief = extractStoryBrief(story);
  const { readLabel, isTopTier } = formatStoryReadMeta(story);
  const visualBadge = detectVisualBadgeLabel(story.visual_html);
  const cleanDateline = cleanStoryDateline(story.dateline);
  const isRolling = isRollingReleaseStory(story);
  const isWeekend =
    edition.window_label.includes('周五') || edition.window_label.includes('周末');

  const uniqueSources = Array.from(new Set(story.sources.map((s) => s.source_name)));
  const sourceSummary =
    uniqueSources.length > 0
      ? `${uniqueSources.slice(0, 2).join(' · ')}${
          story.sources.length > 2 ? ` 等 ${story.sources.length} 源` : ''
        }`
      : '本期编发';

  return (
    <div className="h-full w-full overflow-hidden bg-[var(--bg-paper)] flex flex-col justify-between pl-4 pr-[56px] pt-3 pb-4 select-none">
      {/* 顶部轻量版期眉标 */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] shrink-0">
        <span className="truncate">
          《{edition.title}》{edition.issue_date}
          {isWeekend ? ' · 跨周末合刊' : ''}
        </span>
        <span className="tabular-nums shrink-0 whitespace-nowrap">
          {channelLabel} · {item.index + 1}/{total}
        </span>
      </div>

      {/* 居中主体：可点击拆封飞出的报刊情报信封卡 */}
      <div className="flex-1 min-h-0 flex items-center py-3">
        <div
          role={interactive ? 'button' : undefined}
          tabIndex={interactive ? 0 : undefined}
          data-testid={interactive ? 'envelope-card' : undefined}
          onClick={interactive ? onOpenEnvelope : undefined}
          onKeyDown={
            interactive && onOpenEnvelope
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenEnvelope();
                  }
                }
              : undefined
          }
          className={`envelope-card relative w-full max-h-full bg-[var(--bg-elevated)] border border-[var(--border-rule)] flex flex-col overflow-hidden ${
            interactive ? 'cursor-pointer active:scale-[0.985]' : ''
          }`}
        >
          {/* 顶部信封几何折口与朱砂红 ✦ 封蜡印记 */}
          <div className="relative h-8 w-full shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-paper)]/65 overflow-hidden">
            <svg
              viewBox="0 0 320 32"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full pointer-events-none"
              aria-hidden="true"
            >
              <path
                d="M0 0 L160 28 L320 0"
                fill="none"
                stroke="var(--border-rule)"
                strokeWidth="1"
              />
            </svg>
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[var(--accent-red)] text-white flex items-center justify-center shadow-xs">
              <svg viewBox="0 0 16 16" className="w-2.5 h-2.5 fill-current" aria-hidden="true">
                <path d="M8 1.2 L9.5 6.5 L14.8 8 L9.5 9.5 L8 14.8 L6.5 9.5 L1.2 8 L6.5 6.5 Z" />
              </svg>
            </div>
          </div>

          {/* 信封正面情报摘要内容区 */}
          <div className="px-4 pt-4 pb-3.5 flex flex-col">
            {/* 第一行：编号 + 板块 + 重要度/图表/已拆封印记 */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="tabular-nums font-bold text-[var(--accent-red)] shrink-0">
                  #{serial}
                </span>
                <span
                  className={`px-1.5 py-0.5 text-[11px] font-semibold shrink-0 whitespace-nowrap ${
                    story.dimension === 'headline'
                      ? 'bg-[var(--accent-red)] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {DIMENSION_META[story.dimension].shortCn}
                </span>
                {isTopTier && story.dimension !== 'headline' && (
                  <span className="px-1.5 py-0.5 text-[10.5px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] shrink-0 whitespace-nowrap">
                    重磅
                  </span>
                )}
                {isRolling && (
                  <span className="px-1.5 py-0.5 text-[10.5px] bg-[var(--bg-subtle)] text-[var(--text-muted)] shrink-0 whitespace-nowrap">
                    版本动态
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {story.followup_tag && (
                  <span className="px-1.5 py-0.5 text-[10.5px] font-bold bg-[var(--accent-red-soft)] text-[var(--accent-red)] whitespace-nowrap">
                    {story.followup_tag}
                  </span>
                )}
                {visualBadge && (
                  <span className="px-1.5 py-0.5 text-[10.5px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] whitespace-nowrap">
                    含{visualBadge}
                  </span>
                )}
                {isOpened && (
                  <span className="px-1.5 py-0.5 text-[10.5px] border border-[var(--border-rule)] text-[var(--text-muted)] whitespace-nowrap">
                    已拆封
                  </span>
                )}
              </div>
            </div>

            {/* 报刊衬线大标题 */}
            <h1 className="newspaper-serif text-[20px] sm:text-[22px] font-bold text-[var(--text-ink)] leading-[1.35] mt-3 line-clamp-4">
              {story.headline}
            </h1>

            <div className="w-7 h-[2px] bg-[var(--accent-red)] my-3.5 shrink-0" />

            {/* 精炼导语 / 核心简介（2 秒扫完决定是否拆封精读） */}
            <p className="text-[14.5px] leading-[1.72] text-[var(--text-secondary)] line-clamp-5 text-justify">
              {brief}
            </p>

            {/* 底部来源与阅读量提示 */}
            <div className="mt-4 pt-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
              <span className="truncate">
                {sourceSummary} · {cleanDateline}
              </span>
              <span className="tabular-nums shrink-0 whitespace-nowrap">{readLabel}</span>
            </div>
          </div>

          {/* 底部拆封行动条 */}
          <div className="px-4 py-3 bg-[var(--accent-red-soft)]/55 border-t border-dashed border-[var(--accent-red)]/35 flex items-center justify-between text-xs font-bold text-[var(--accent-red)] shrink-0">
            <span className="flex items-center gap-1.5">
              <EnvelopeOpenIcon className="w-4 h-4" />
              <span>轻点拆封 · 飞出阅读全文</span>
            </span>
            <span aria-hidden="true">↗</span>
          </div>
        </div>
      </div>

      {/* 屏幕最底部：轻巧的下一封预告与手势指引 */}
      <div className="shrink-0 text-[11.5px] text-[var(--text-muted)] truncate">
        {nextItem ? (
          <span>
            ↑ 上滑跳过 · 下一封 #{nextItem.serial}：{nextItem.story.headline}
          </span>
        ) : (
          <span>已是本频道最后一封 · 点击顶栏切换板块或右侧目录</span>
        )}
      </div>
    </div>
  );
}
