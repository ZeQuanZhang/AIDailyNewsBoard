/**
 * 报道级深度交互弹层集合模块。
 *
 * 包含三类按需唤出的无噪音检视弹层：
 * 1. SourceAttributionModal：多源合稿原始出处核查与原文网页直达抽屉。
 * 2. TimelineHistoryModal：关联事件跨期历史脉络串读时间线（点击「续报」或「历史脉络」唤出）。
 * 3. VisualLightboxModal：矢量 SVG 图表与多列报刊三线表全屏宽幅横滑精看弹层。
 */

import { useEffect, useState } from 'react';
import { Browser } from '@capacitor/browser';
import type {
  CompiledStory,
  ConnectionSettings,
  SourceRef,
  StorySearchHit,
} from '../types';
import { fetchStoryTimeline } from '../services/api';
import { searchCachedStoriesOffline } from '../services/offlineStore';

/**
 * 从报道标题与实体列表中提取用于跨期历史脉络匹配的核心检索词。
 */
function deriveTimelineTerms(story: CompiledStory): string[] {
  if (story.entities && story.entities.length > 0) {
    return story.entities.slice(0, 4);
  }
  const latinMatches = story.headline.match(/[A-Za-z0-9][A-Za-z0-9._-]{2,}/g) || [];
  if (latinMatches.length > 0) {
    return latinMatches.slice(0, 3);
  }
  return [story.headline.slice(0, 6)];
}

interface SourceModalProps {
  headline: string;
  refs: SourceRef[];
  onClose: () => void;
}

/**
 * 渲染单篇合稿报道关联的全部原始信源出处核查抽屉。
 */
export function SourceAttributionModal({ headline, refs, onClose }: SourceModalProps) {
  /**
   * 调用系统内置浏览器打开指定原始信源网页。
   */
  async function openUrl(url: string) {
    if (!url) return;
    await Browser.open({ url });
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--bg-scrim)] flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-paper)] border-t-2 border-[var(--accent-red)] px-4 pt-4 pb-10 max-h-[75vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
          <div>
            <div className="text-[11px] font-bold text-[var(--accent-red)]">
              多源交叉合稿 · 原始出处核查（{refs.length} 处）
            </div>
            <div className="text-sm font-semibold text-[var(--text-ink)] mt-0.5">{headline}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-2.5 text-xs text-[var(--text-muted)]"
          >
            关闭
          </button>
        </div>

        <ul className="mt-2 divide-y divide-[var(--border-hairline)]">
          {refs.map((ref, idx) => (
            <li key={`${ref.url}-${idx}`}>
              <button
                type="button"
                onClick={() => openUrl(ref.url)}
                className="w-full text-left py-3 active:bg-[var(--bg-subtle)]"
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="font-semibold text-[var(--text-ink)]">{ref.source_name}</span>
                  <span className="tabular-nums">{ref.published_at}</span>
                </div>
                <div className="text-sm text-[var(--text-ink)] mt-1">{ref.title}</div>
                <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">{ref.url}</div>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

interface TimelineModalProps {
  conn: ConnectionSettings;
  currentEditionId: string;
  story: CompiledStory;
  onClose: () => void;
  onJumpToStory: (editionId: string, storyId: string) => void;
}

/**
 * 渲染同一主体或事件跨越往期早晚报的历史演进脉络抽屉。
 */
export function TimelineHistoryModal({
  conn,
  currentEditionId,
  story,
  onClose,
  onJumpToStory,
}: TimelineModalProps) {
  const [hits, setHits] = useState<StorySearchHit[]>([]);
  const [loading, setLoading] = useState(true);
  const terms = deriveTimelineTerms(story);

  useEffect(() => {
    let cancelled = false;
    /**
     * 优先请求服务端全量历史库检索关联脉络，离线时自动回退本地缓存库。
     */
    async function loadTimeline() {
      setLoading(true);
      try {
        const remote = await fetchStoryTimeline(conn, terms, currentEditionId, story.id);
        if (!cancelled) setHits(remote);
      } catch {
        const local = await searchCachedStoriesOffline(terms, currentEditionId, story.id);
        if (!cancelled) setHits(local);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadTimeline();
    return () => {
      cancelled = true;
    };
  }, [conn, currentEditionId, story.id]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--bg-scrim)] flex items-end justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-paper)] border-t-2 border-[var(--accent-red)] px-4 pt-4 pb-10 max-h-[78vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
          <div>
            <div className="text-[11px] font-bold text-[var(--accent-red)]">
              跨期关联脉络 · 检索锚点：{terms.join(' / ')}
            </div>
            <div className="text-sm font-semibold text-[var(--text-ink)] mt-0.5">
              {story.headline}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-2.5 text-xs text-[var(--text-muted)]"
          >
            关闭
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            正在检索往期历史报道脉络...
          </div>
        ) : hits.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            往期报库中暂未检索到更早的同主题报道（当前可能为首次见报事件）
          </div>
        ) : (
          <ol className="mt-4 relative border-l border-[var(--border-rule)] ml-2 space-y-4">
            {hits.map((hit) => (
              <li key={`${hit.edition_id}:${hit.story_id}`} className="pl-4 relative">
                <span className="absolute -left-[4.5px] top-1.5 w-2 h-2 rounded-full bg-[var(--accent-red)]" />
                <button
                  type="button"
                  onClick={() => {
                    onJumpToStory(hit.edition_id, hit.story_id);
                    onClose();
                  }}
                  className="w-full text-left active:opacity-80"
                >
                  <div className="text-[11px] font-semibold text-[var(--accent-red)]">
                    《{hit.edition_title}》{hit.issue_date} · {hit.dateline}
                  </div>
                  <div className="newspaper-serif text-sm font-bold text-[var(--text-ink)] mt-0.5">
                    {hit.headline}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                    {hit.excerpt}
                  </p>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

interface LightboxModalProps {
  headline: string;
  visualHtml: string;
  onClose: () => void;
}

/**
 * 渲染支持横向宽幅滑动与细节查看的图表/三线表全屏检视层。
 */
export function VisualLightboxModal({ headline, visualHtml, onClose }: LightboxModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--bg-scrim)] flex flex-col justify-center p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl mx-auto bg-[var(--bg-paper)] border border-[var(--border-rule)] p-4 max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
          <div className="text-xs font-bold text-[var(--text-ink)] truncate">{headline}</div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-3 text-xs font-semibold text-[var(--accent-red)] border border-[var(--border-rule)] shrink-0"
          >
            退出全屏
          </button>
        </div>

        <div className="mt-3 overflow-auto flex-1">
          <div
            className="min-w-[580px] pb-2"
            dangerouslySetInnerHTML={{ __html: visualHtml }}
          />
        </div>
        <div className="pt-2 text-[11px] text-[var(--text-muted)] text-center">
          可左右滑动完整检视多列财务与技术参数对比表
        </div>
      </div>
    </div>
  );
}
