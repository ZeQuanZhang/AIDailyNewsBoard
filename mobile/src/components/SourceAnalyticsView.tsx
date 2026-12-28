/**
 * 本期报纸信源分布与交叉印证透视视图组件（Tab 2：信源分布）。
 *
 * 100% 聚焦剖析当前正在阅读的这期报纸的情报结构（全局信源增删开关已收纳至设置页）：
 * 1. 采编漏斗四联指标卡（候选入库 → 去重成稿 → 累计源引次数 → 多源交叉印证率）。
 * 2. 国内外与技术/商业四象限结构比例条。
 * 3. 《经济学人》风格本期信源贡献度排行条形图；点击任一信源可反向筛选列出该源在本期贡献的全部报道并一键直达正文。
 */

import { useMemo, useState } from 'react';
import type { CompiledStory, DimensionKey, NewspaperEdition } from '../types';
import { DIMENSION_META, getDimensionOrder } from '../types';

interface SourceAnalyticsViewProps {
  edition: NewspaperEdition | null;
  onJumpToStory: (storyId: string) => void;
}

interface SourceRankRow {
  sourceName: string;
  count: number;
  sharePct: number;
  stories: CompiledStory[];
}

/**
 * 汇总计算当前期刊内各信源的入选贡献篇数、交叉合稿比例与维度分布。
 */
function computeEditionAnalytics(edition: NewspaperEdition) {
  const bySource = new Map<string, CompiledStory[]>();
  let totalCitations = 0;
  let multiSourceStories = 0;

  for (const story of edition.stories) {
    const uniqueNamesInStory = new Set<string>();
    for (const ref of story.sources) {
      totalCitations += 1;
      uniqueNamesInStory.add(ref.source_name);
    }
    if (story.sources.length >= 2) {
      multiSourceStories += 1;
    }
    for (const name of uniqueNamesInStory) {
      const list = bySource.get(name) || [];
      list.push(story);
      bySource.set(name, list);
    }
  }

  const totalStories = Math.max(1, edition.story_count);
  const ranking: SourceRankRow[] = Array.from(bySource.entries())
    .map(([sourceName, stories]) => ({
      sourceName,
      count: stories.length,
      sharePct: (stories.length / totalStories) * 100,
      stories,
    }))
    .sort((a, b) => b.count - a.count || a.sourceName.localeCompare(b.sourceName));

  const dimBreakdown: { key: DimensionKey; label: string; count: number; pct: number }[] = [];
  for (const key of getDimensionOrder(edition.edition_type)) {
    const c = edition.stories.filter((s) => s.dimension === key).length;
    if (c > 0) {
      dimBreakdown.push({
        key,
        label: DIMENSION_META[key].cn,
        count: c,
        pct: (c / totalStories) * 100,
      });
    }
  }

  return {
    totalCitations,
    multiSourceStories,
    multiSourcePct: (multiSourceStories / totalStories) * 100,
    uniqueSourcesCount: ranking.length,
    ranking,
    dimBreakdown,
  };
}

/**
 * 渲染本期报纸的信源贡献度排行榜与反向穿透报道列表。
 */
export function SourceAnalyticsView({ edition, onJumpToStory }: SourceAnalyticsViewProps) {
  const [selectedSource, setSelectedSource] = useState<string>('');

  const stats = useMemo(
    () => (edition ? computeEditionAnalytics(edition) : null),
    [edition]
  );

  if (!edition || !stats) {
    return (
      <section className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+24px)] pb-24 text-center text-xs text-[var(--text-muted)]">
        当前暂无已加载的期刊数据，请先连接服务器同步最新期刊。
      </section>
    );
  }

  const maxSourceCount = stats.ranking[0]?.count || 1;
  const activeRow = stats.ranking.find((r) => r.sourceName === selectedSource) || null;

  return (
    <section className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-28 space-y-6">
      {/* 顶部刊期标识 */}
      <div className="border-t-[3px] border-[var(--accent-red)] pt-2.5 pb-3 border-b border-[var(--border-rule)]">
        <div className="text-[10.5px] font-bold tracking-widest text-[var(--accent-red)]">
          SOURCE INTELLIGENCE · 本期情报溯源透视
        </div>
        <h1 className="newspaper-serif text-xl font-bold text-[var(--text-ink)] mt-1">
          《{edition.title}》{edition.issue_date} 信源分布
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">{edition.window_label}</p>
      </div>

      {/* 1. 采编漏斗四宫格核心指标 */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-muted)]">原始候选全文</div>
          <div className="tabular-nums newspaper-serif text-2xl font-bold text-[var(--text-ink)] mt-0.5">
            {edition.total_raw_count}
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1">篇</span>
          </div>
        </div>

        <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-muted)]">去重合稿正式报道</div>
          <div className="tabular-nums newspaper-serif text-2xl font-bold text-[var(--accent-red)] mt-0.5">
            {edition.story_count}
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1">篇</span>
          </div>
        </div>

        <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-muted)]">入选活跃信源家数 / 总源引</div>
          <div className="tabular-nums newspaper-serif text-2xl font-bold text-[var(--text-ink)] mt-0.5">
            {stats.uniqueSourcesCount}
            <span className="text-xs font-normal text-[var(--text-muted)] mx-1">家 /</span>
            <span className="text-base">{stats.totalCitations}</span>
            <span className="text-xs font-normal text-[var(--text-muted)] ml-0.5">次</span>
          </div>
        </div>

        <div className="p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
          <div className="text-[11px] text-[var(--text-muted)]">多源交叉核验合稿率</div>
          <div className="tabular-nums newspaper-serif text-2xl font-bold text-[var(--text-ink)] mt-0.5">
            {stats.multiSourcePct.toFixed(0)}%
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1">
              ({stats.multiSourceStories}篇≥2源)
            </span>
          </div>
        </div>
      </div>

      {/* 2. 四象限版面篇幅构成 */}
      <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] space-y-2.5">
        <div className="text-xs font-bold text-[var(--text-ink)] border-l-2 border-[var(--accent-red)] pl-2">
          本期版面维度构成
        </div>
        <div className="space-y-2">
          {stats.dimBreakdown.map((d) => (
            <div key={d.key} className="text-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[var(--text-ink)] font-medium">{d.label}</span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  {d.count} 篇 ({d.pct.toFixed(1)}%)
                </span>
              </div>
              <div className="h-1.5 w-full bg-[var(--bg-subtle)]">
                <div
                  className="h-full bg-[var(--text-secondary)]"
                  style={{ width: `${Math.max(2, d.pct)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. 《经济学人》风格信源贡献度排行（支持点击穿透查看对应报道） */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between">
          <div className="text-xs font-bold text-[var(--text-ink)] border-l-2 border-[var(--accent-red)] pl-2">
            本期各信源入选报道贡献排行（点击信源筛选文章）
          </div>
          {selectedSource && (
            <button
              type="button"
              onClick={() => setSelectedSource('')}
              className="text-xs text-[var(--accent-red)] font-semibold"
            >
              清除筛选
            </button>
          )}
        </div>

        <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-rule)]">
          {stats.ranking.map((row, idx) => {
            const isSelected = row.sourceName === selectedSource;
            const barWidth = (row.count / maxSourceCount) * 100;
            return (
              <div key={row.sourceName} className="py-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSource((cur) => (cur === row.sourceName ? '' : row.sourceName))
                  }
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[var(--text-ink)] flex items-center gap-2">
                      <span className="tabular-nums text-[10.5px] text-[var(--text-muted)] w-4">
                        {idx + 1}
                      </span>
                      <span className={isSelected ? 'text-[var(--accent-red)]' : ''}>
                        {row.sourceName}
                      </span>
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      <strong>{row.count}</strong> 篇报道引用 · 占全刊 {row.sharePct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="pl-6">
                    <div className="h-2 w-full bg-[var(--bg-subtle)]">
                      <div
                        className={`h-full ${
                          idx === 0 || isSelected
                            ? 'bg-[var(--accent-red)]'
                            : 'bg-[var(--text-secondary)]'
                        }`}
                        style={{ width: `${Math.max(3, barWidth)}%` }}
                      />
                    </div>
                  </div>
                </button>

                {/* 展开该信源在本期贡献的具体报道清单，点击直达正文 */}
                {isSelected && activeRow && (
                  <ul className="mt-3 ml-6 pl-3 border-l-2 border-[var(--accent-red)] space-y-2">
                    {activeRow.stories.map((st) => (
                      <li key={`${row.sourceName}-${st.id}`}>
                        <button
                          type="button"
                          onClick={() => onJumpToStory(st.id)}
                          className="w-full text-left py-1 active:opacity-75"
                        >
                          <div className="text-[10.5px] text-[var(--accent-red)] font-semibold">
                            {DIMENSION_META[st.dimension].shortCn} · {st.dateline}
                          </div>
                          <div className="newspaper-serif text-sm font-bold text-[var(--text-ink)]">
                            {st.headline}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
