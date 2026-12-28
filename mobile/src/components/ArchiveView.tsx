/**
 * 往期报库书架、跨期深度全文报道检索与个人剪报夹视图组件（Tab 3：往期报库）。
 *
 * 升级为独立一级全屏视图：
 * 1. 「全部往期期刊」：展示所有历史早报/晚报/跨周末合刊、本地离线缓存徽章、单期阅读进度与 A4 PDF 直达按钮。
 * 2. 跨期全文报道搜索引擎：输入模型/公司名直接搜出所有历史期数中的具体文章标题与摘要片段，点击直达对应期数的对应段落。
 * 3. 「我的剪报」：集中管理通勤途中收藏的重点报道，支持一键复制 Markdown、回跳原刊或移除收藏。
 */

import { useEffect, useState } from 'react';
import { Browser } from '@capacitor/browser';
import type {
  BookmarkedClipping,
  ConnectionSettings,
  EditionSummary,
  StorySearchHit,
} from '../types';
import {
  buildEditionPdfUrl,
  fetchEditionList,
  searchArchiveStories,
} from '../services/api';
import {
  listCachedEditions,
  searchCachedStoriesOffline,
} from '../services/offlineStore';
import { CopyMdIcon, SearchIcon } from './Icons';

interface ArchiveViewProps {
  conn: ConnectionSettings;
  initialEditions: EditionSummary[];
  currentEditionId: string;
  readSet: Set<string>;
  clippings: BookmarkedClipping[];
  onSelectEdition: (editionId: string) => void;
  onJumpCrossEditionStory: (editionId: string, storyId: string) => void;
  onRemoveClippingKey: (clippingKey: string) => void;
}

/**
 * 渲染独立一级往期报库、跨期报道级全文搜索及个人剪报收藏夹。
 */
export function ArchiveView({
  conn,
  initialEditions,
  currentEditionId,
  readSet,
  clippings,
  onSelectEdition,
  onJumpCrossEditionStory,
  onRemoveClippingKey,
}: ArchiveViewProps) {
  const [subTab, setSubTab] = useState<'editions' | 'clippings'>('editions');
  const [query, setQuery] = useState('');
  const [editions, setEditions] = useState<EditionSummary[]>(initialEditions);
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());
  const [storyHits, setStoryHits] = useState<StorySearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    if (initialEditions.length > 0 && editions.length === 0) {
      setEditions(initialEditions);
    }
  }, [initialEditions, editions.length]);

  useEffect(() => {
    let cancelled = false;
    /**
     * 同步往期列表与本地已离线缓存的期刊 ID 集合。
     */
    async function loadShelf() {
      if (editions.length === 0) setLoading(true);
      const localCached = await listCachedEditions();
      if (!cancelled) {
        setCachedIds(new Set(localCached.map((e) => e.id)));
        if (editions.length === 0 && localCached.length > 0) {
          setEditions(localCached);
        }
      }
      if (!conn.serverUrl || !conn.apiToken) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const remote = await fetchEditionList(conn);
        if (!cancelled) {
          setEditions(remote);
          setOfflineMode(false);
        }
      } catch {
        if (!cancelled) {
          if (localCached.length > 0) setEditions(localCached);
          setOfflineMode(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadShelf();
    return () => {
      cancelled = true;
    };
  }, [conn]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setStoryHits([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const hits = await searchArchiveStories(conn, q);
        if (!cancelled) setStoryHits(hits);
      } catch {
        const localHits = await searchCachedStoriesOffline(q.split(/\s+/));
        if (!cancelled) setStoryHits(localHits);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [conn, query]);

  /**
   * 将剪报夹中的单篇收藏复制为带原始出处链接的 Markdown 文本。
   */
  async function copyClippingMarkdown(item: BookmarkedClipping) {
    const lines = [
      `# ${item.headline}`,
      `> 出处：《${item.edition_title}》（${item.issue_date}） · ${item.dateline}`,
      '',
      ...item.paragraphs.map((p) => `${p}\n`),
    ];
    if (item.sources.length > 0) {
      lines.push('### 原始信源链接');
      for (const s of item.sources) {
        lines.push(`- [${s.source_name}：${s.title}](${s.url})`);
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim());
      setCopiedKey(item.key);
      window.setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      // 忽略无剪贴板权限环境
    }
  }

  return (
    <section className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-28 space-y-4">
      <div className="border-t-[3px] border-[var(--accent-red)] pt-2.5 pb-3 border-b border-[var(--border-rule)] flex items-end justify-between gap-2">
        <div>
          <div className="text-[10.5px] font-bold tracking-widest text-[var(--accent-red)]">
            EDITION ARCHIVE & CLIPPINGS · 往期报库与剪报
          </div>
          <h1 className="newspaper-serif text-xl font-bold text-[var(--text-ink)] mt-1">
            报刊归档与跨期检索
          </h1>
        </div>
        {offlineMode && (
          <span className="text-[11px] font-semibold text-[var(--accent-red)]">
            离线模式（展示已缓存刊期）
          </span>
        )}
      </div>

      {/* 顶部分段切换：往期书架 vs 我的剪报 */}
      <div className="grid grid-cols-2 border border-[var(--border-rule)] bg-[var(--bg-elevated)] text-xs font-semibold">
        <button
          type="button"
          onClick={() => setSubTab('editions')}
          className={`min-h-[42px] ${
            subTab === 'editions'
              ? 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          全部往期期刊（{editions.length}）
        </button>
        <button
          type="button"
          onClick={() => setSubTab('clippings')}
          className={`min-h-[42px] ${
            subTab === 'clippings'
              ? 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          我的剪报夹（{clippings.length}）
        </button>
      </div>

      {subTab === 'editions' ? (
        <>
          {/* 跨期报道级全文检索框 */}
          <div className="relative">
            <SearchIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="跨全部历史期刊检索模型、公司或事件（如 Anthropic、GLM、vLLM）..."
              className="w-full min-h-[42px] pl-9 pr-3 py-2 bg-[var(--bg-elevated)] border border-[var(--border-rule)] text-xs text-[var(--text-ink)] focus:outline-none focus:border-[var(--accent-red)]"
            />
          </div>

          {query.trim() ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                跨期报道命中结果（{storyHits.length} 条）
              </div>
              {loading && (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  正在检索历史报道...
                </div>
              )}
              {!loading && storyHits.length === 0 && (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  未在往期报库中找到包含「{query.trim()}」的报道
                </div>
              )}
              <ul className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-rule)]">
                {storyHits.map((hit) => (
                  <li key={`${hit.edition_id}:${hit.story_id}`} className="py-3">
                    <button
                      type="button"
                      onClick={() => onJumpCrossEditionStory(hit.edition_id, hit.story_id)}
                      className="w-full text-left active:opacity-75"
                    >
                      <div className="text-[11px] font-semibold text-[var(--accent-red)]">
                        《{hit.edition_title}》{hit.issue_date} · {hit.dateline}
                      </div>
                      <div className="newspaper-serif text-base font-bold text-[var(--text-ink)] mt-0.5">
                        {hit.headline}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                        {hit.excerpt}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-rule)] border-t border-b border-[var(--border-rule)]">
              {editions.map((ed) => {
                const isCurrent = ed.id === currentEditionId;
                const isCached = cachedIds.has(ed.id);
                let readInEd = 0;
                readSet.forEach((k) => {
                  if (k.startsWith(`${ed.id}:`)) readInEd += 1;
                });
                const readPct = Math.min(100, (readInEd / Math.max(1, ed.story_count)) * 100);

                return (
                  <li key={ed.id} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectEdition(ed.id)}
                        className="flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="newspaper-serif text-base font-bold text-[var(--text-ink)]">
                            {ed.title}
                          </span>
                          <span className="tabular-nums text-xs text-[var(--text-muted)]">
                            {ed.issue_date}
                          </span>
                          {isCurrent && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[var(--accent-red)] text-white">
                              当前阅读
                            </span>
                          )}
                          {isCached && (
                            <span className="px-1.5 py-0.5 text-[10px] border border-[var(--border-rule)] text-[var(--text-secondary)]">
                              已离线
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-1">
                          {ed.window_label}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          Browser.open({ url: buildEditionPdfUrl(conn, ed.id) })
                        }
                        className="tabular-nums min-h-[34px] px-2.5 text-xs font-semibold text-[var(--accent-red)] border border-[var(--accent-red)]/50 shrink-0"
                      >
                        PDF ({ed.page_count}页)
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
                      <div className="flex-1 h-1 bg-[var(--bg-subtle)]">
                        <div
                          className="h-full bg-[var(--accent-red)]"
                          style={{ width: `${readPct}%` }}
                        />
                      </div>
                      <span className="tabular-nums shrink-0">
                        已读 {readInEd} / {ed.story_count} 篇
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : clippings.length === 0 ? (
        <div className="py-16 text-center text-xs text-[var(--text-muted)]">
          剪报夹暂空。在读报时点击任意报道右下角的「剪报」即可将重要技术参数与财报收藏至此。
        </div>
      ) : (
        <ul className="divide-y divide-[var(--border-rule)] border-t border-b border-[var(--border-rule)]">
          {clippings.map((item) => (
            <li key={item.key} className="py-3.5 space-y-2">
              <button
                type="button"
                onClick={() => onJumpCrossEditionStory(item.edition_id, item.story_id)}
                className="w-full text-left"
              >
                <div className="text-[11px] font-semibold text-[var(--accent-red)]">
                  《{item.edition_title}》{item.issue_date} · {item.dateline}
                </div>
                <div className="newspaper-serif text-base font-bold text-[var(--text-ink)] mt-0.5">
                  {item.headline}
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                  {item.excerpt}
                </p>
              </button>

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-1">
                <button
                  type="button"
                  onClick={() => void copyClippingMarkdown(item)}
                  className="min-h-[34px] flex items-center gap-1 text-[var(--text-secondary)]"
                >
                  <CopyMdIcon className="w-3.5 h-3.5" />
                  <span>{copiedKey === item.key ? '已复制 Markdown' : '复制 Markdown'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveClippingKey(item.key)}
                  className="min-h-[34px] text-[var(--accent-red)]"
                >
                  移除剪报
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
