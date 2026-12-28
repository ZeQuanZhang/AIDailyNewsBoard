/**
 * 报道级深度交互弹层集合模块。
 *
 * 包含三类按需唤出的无噪音底部检视抽屉：
 * 1. SourceAttributionModal：多源合稿原始出处核查与原文网页直达抽屉。
 * 2. TimelineHistoryModal：基于本地各期报库精准实体匹配的同事件脉络抽屉（区分往期前情与同刊关联）。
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

const GENERIC_ENTITIES = new Set([
  'ai', 'llm', 'openai', 'anthropic', 'google', 'deepmind', 'google deepmind',
  'gemini', 'nvidia', 'meta', 'microsoft', 'apple', 'amazon', 'xai', 'deepseek',
  'mistral', '谷歌', '英伟达', '微软', '苹果', '阿里', '腾讯', '字节', '华为', '大模型',
]);

/**
 * 优先提取具体项目/版本号/人名等专有实体（把泛用大厂词后置），提升同事件脉络匹配精准度。
 */
function deriveTimelineTerms(story: CompiledStory): string[] {
  const raw = (story.entities || []).map((e) => e.trim()).filter((e) => e.length >= 2);
  const specific = raw.filter((e) => !GENERIC_ENTITIES.has(e.toLowerCase()));
  const generic = raw.filter((e) => GENERIC_ENTITIES.has(e.toLowerCase()));
  const combined = [...specific, ...generic];
  if (combined.length > 0) {
    return combined.slice(0, 6);
  }
  const latinMatches = story.headline.match(/[A-Za-z0-9][A-Za-z0-9._-]{2,}/g) || [];
  if (latinMatches.length > 0) {
    return latinMatches.slice(0, 4);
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
            className="min-h-[36px] px-2.5 text-xs text-[var(--text-muted)] shrink-0"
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
 * 渲染仅基于本地各期已发报库精准串起的「往期前情 / 同刊关联」事件脉络抽屉。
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
     * 请求服务端本地报库精准脉络接口（零大模型调用），断网时回退本地离线缓存检索。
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

  const priorHits = hits.filter((h) => h.edition_id !== currentEditionId);
  const sameEditionHits = hits.filter((h) => h.edition_id === currentEditionId);

  /**
   * 渲染单个脉络分组列表（往期前情或同刊关联）。
   */
  function renderGroup(title: string, list: StorySearchHit[]) {
    if (list.length === 0) return null;
    return (
      <div className="mt-4">
        <div className="text-[11px] font-bold text-[var(--text-muted)] mb-2">{title}</div>
        <ol className="relative border-l border-[var(--border-rule)] ml-2 space-y-3.5">
          {list.map((hit) => (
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
                  《{hit.edition_title}》{hit.issue_date}
                </div>
                <div className="newspaper-serif text-sm font-bold text-[var(--text-ink)] mt-0.5">
                  {hit.headline}
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed line-clamp-2">
                  {hit.excerpt}
                </p>
              </button>
            </li>
          ))}
        </ol>
      </div>
    );
  }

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
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[var(--accent-red)]">
              各期报库精准脉络 · 核心锚点：{terms.slice(0, 4).join(' / ')}
            </div>
            <div className="text-sm font-semibold text-[var(--text-ink)] mt-0.5">
              {story.headline}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-2.5 text-xs text-[var(--text-muted)] shrink-0"
          >
            关闭
          </button>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            正在检索本地各期报库同事件脉络...
          </div>
        ) : hits.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            各期报库暂未收录更早的同事件前情（本期为该事件首次见报）
          </div>
        ) : (
          <>
            {renderGroup(`往期前情报道（${priorHits.length}）`, priorHits)}
            {renderGroup(`同刊相关专题（${sameEditionHits.length}）`, sameEditionHits)}
          </>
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
