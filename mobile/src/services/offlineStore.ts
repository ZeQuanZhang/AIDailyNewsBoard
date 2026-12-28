/**
 * 通勤离线报库、卡片阅读进度游标、剪报收藏夹及阅读外观偏好持久化模块。
 *
 * 使用 IndexedDB 存储完整期刊正文与内联矢量图表，使用 localStorage 存储连接凭据、
 * 主题/字号/默认首屏模式偏好、每期阅读卡片游标索引、已读标记及个人剪报收藏夹。
 */

import type {
  BookmarkedClipping,
  CompiledStory,
  ConnectionSettings,
  EditionSummary,
  NewspaperEdition,
  ReaderPreferences,
  StorySearchHit,
} from '../types';

const DB_NAME = 'ai_observer_offline_db';
const DB_VERSION = 1;
const STORE_EDITIONS = 'editions';
const CONN_KEY = 'ai_observer_conn_v1';
const PREFS_KEY = 'ai_observer_reader_prefs_v1';
const CURSOR_PREFIX = 'ai_observer_cursor_';
const READ_IDS_KEY = 'ai_observer_read_stories_v1';
const CLIPPINGS_KEY = 'ai_observer_clippings_v1';

/**
 * 读取本地持久化的私人服务器地址与访问密钥。
 */
export function loadConnectionSettings(): ConnectionSettings {
  try {
    const raw = localStorage.getItem(CONN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ConnectionSettings;
      if (parsed.serverUrl) {
        return {
          serverUrl: parsed.serverUrl.replace(/\/+$/, ''),
          apiToken: parsed.apiToken || '',
        };
      }
    }
  } catch {
    // 忽略损坏缓存，回退默认地址
  }
  const envDefaultUrl =
    (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined)?.trim() || '';
  return {
    serverUrl: envDefaultUrl.replace(/\/+$/, ''),
    apiToken: '',
  };
}

/**
 * 保存用户在客户端填写的服务器地址与 API Token。
 */
export function saveConnectionSettings(cfg: ConnectionSettings): ConnectionSettings {
  const clean: ConnectionSettings = {
    serverUrl: cfg.serverUrl.trim().replace(/\/+$/, ''),
    apiToken: cfg.apiToken.trim(),
  };
  localStorage.setItem(CONN_KEY, JSON.stringify(clean));
  return clean;
}

/**
 * 读取用户的主题模式、三档正文字号及默认首屏模式（默认进入导读卡片流）。
 */
export function loadReaderPreferences(): ReaderPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReaderPreferences>;
      return {
        themeMode: parsed.themeMode || 'light',
        fontScale: parsed.fontScale || 'standard',
        defaultEntryMode: parsed.defaultEntryMode === 'deck' ? 'deck' : 'feed',
      };
    }
  } catch {
    // 回退至日间标准字号与卡片流首屏
  }
  return { themeMode: 'light', fontScale: 'standard', defaultEntryMode: 'feed' };
}

/**
 * 保存用户的日夜主题、正文字号与默认首屏阅读模式设置。
 */
export function saveReaderPreferences(prefs: ReaderPreferences): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

/**
 * 打开或初始化本地 IndexedDB 离线期刊数据库。
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_EDITIONS)) {
        db.createObjectStore(STORE_EDITIONS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * 将完整单期报纸（含全部正文、图表及出版铭牌）写入本地离线库。
 */
export async function cacheEditionOffline(edition: NewspaperEdition): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_EDITIONS, 'readwrite');
    tx.objectStore(STORE_EDITIONS).put(edition);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 从本地离线库按期刊 ID 读取缓存的完整报纸。
 */
export async function getCachedEdition(editionId: string): Promise<NewspaperEdition | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_EDITIONS, 'readonly');
      const req = tx.objectStore(STORE_EDITIONS).get(editionId);
      req.onsuccess = () => resolve((req.result as NewspaperEdition | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/**
 * 读取本地已离线缓存的全部完整期刊对象（按出刊时间倒序）。
 */
export async function listCachedFullEditions(): Promise<NewspaperEdition[]> {
  try {
    const db = await openDatabase();
    const all = await new Promise<NewspaperEdition[]>((resolve, reject) => {
      const tx = db.transaction(STORE_EDITIONS, 'readonly');
      const req = tx.objectStore(STORE_EDITIONS).getAll();
      req.onsuccess = () => resolve((req.result as NewspaperEdition[]) || []);
      req.onerror = () => reject(req.error);
    });
    return all.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  } catch {
    return [];
  }
}

/**
 * 获取本地已离线缓存的期刊摘要清单。
 */
export async function listCachedEditions(): Promise<EditionSummary[]> {
  return listCachedFullEditions();
}

/**
 * 在本地离线已缓存期刊中执行全文报道检索（供地铁断网状态下检索往期与历史脉络）。
 */
export async function searchCachedStoriesOffline(
  terms: string[],
  excludeEditionId = '',
  excludeStoryId = ''
): Promise<StorySearchHit[]> {
  const clean = terms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2);
  if (clean.length === 0) return [];
  const editions = await listCachedFullEditions();
  const hits: StorySearchHit[] = [];
  for (const ed of editions) {
    for (const st of ed.stories) {
      if (ed.id === excludeEditionId && st.id === excludeStoryId) continue;
      const hay = `${st.headline}\n${(st.entities || []).join(' ')}\n${st.paragraphs.join(' ')}`.toLowerCase();
      if (clean.some((term) => hay.includes(term))) {
        const first = st.paragraphs[0] || '';
        hits.push({
          edition_id: ed.id,
          edition_title: ed.title,
          edition_type: ed.edition_type,
          issue_date: ed.issue_date,
          story_id: st.id,
          dimension: st.dimension,
          followup_tag: st.followup_tag,
          dateline: st.dateline,
          headline: st.headline,
          excerpt: first.length > 130 ? `${first.slice(0, 130)}…` : first,
        });
      }
    }
  }
  return hits.slice(0, 30);
}

/**
 * 持久化指定期刊当前读到的卡片索引号（0-based），支撑跨会话通勤断点续读。
 */
export function saveEditionCursorIndex(editionId: string, storyIndex: number): void {
  localStorage.setItem(`${CURSOR_PREFIX}${editionId}`, String(Math.max(0, Math.floor(storyIndex))));
}

/**
 * 读取指定期刊上次阅读到的卡片索引号（0-based）。
 */
export function loadEditionCursorIndex(editionId: string): number {
  const raw = localStorage.getItem(`${CURSOR_PREFIX}${editionId}`);
  const val = raw ? Number(raw) : 0;
  return Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
}

/**
 * 读取已标记为已读的报道唯一键集合（格式为 editionId:storyId）。
 */
export function loadReadStorySet(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_IDS_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

/**
 * 将某篇报道标记为已读并持久化（上限保留最近 2000 条）。
 */
export function markStoryAsRead(editionId: string, storyId: string): Set<string> {
  const set = loadReadStorySet();
  const key = `${editionId}:${storyId}`;
  if (set.has(key)) return set;
  set.add(key);
  const arr = Array.from(set).slice(-2000);
  localStorage.setItem(READ_IDS_KEY, JSON.stringify(arr));
  return new Set(arr);
}

/**
 * 读取用户的个人剪报收藏列表（按收藏时间倒序）。
 */
export function loadClippings(): BookmarkedClipping[] {
  try {
    const raw = localStorage.getItem(CLIPPINGS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as BookmarkedClipping[];
  } catch {
    return [];
  }
}

/**
 * 切换某篇报道的剪报收藏状态（未收藏则加入剪报夹，已收藏则移除），返回最新剪报列表。
 */
export function toggleStoryClipping(
  edition: NewspaperEdition,
  story: CompiledStory
): BookmarkedClipping[] {
  const key = `${edition.id}:${story.id}`;
  const current = loadClippings();
  const exists = current.some((c) => c.key === key);
  let next: BookmarkedClipping[];
  if (exists) {
    next = current.filter((c) => c.key !== key);
  } else {
    const first = story.paragraphs[0] || '';
    const item: BookmarkedClipping = {
      key,
      edition_id: edition.id,
      edition_title: edition.title,
      issue_date: edition.issue_date,
      story_id: story.id,
      dimension: story.dimension,
      dateline: story.dateline,
      headline: story.headline,
      excerpt: first.length > 140 ? `${first.slice(0, 140)}…` : first,
      paragraphs: story.paragraphs,
      sources: story.sources,
      saved_at: new Date().toISOString(),
    };
    next = [item, ...current];
  }
  localStorage.setItem(CLIPPINGS_KEY, JSON.stringify(next));
  return next;
}

/**
 * 将单篇报道格式化为带刊期、标题、正文与原始出处链接的纯净 Markdown 文本。
 */
export function formatStoryAsMarkdown(edition: NewspaperEdition, story: CompiledStory): string {
  const lines: string[] = [
    `# ${story.headline}`,
    `> 出处：《${edition.title}》（${edition.issue_date}） · ${story.dateline}`,
    '',
    ...story.paragraphs.map((p) => `${p}\n`),
  ];
  if (story.sources.length > 0) {
    lines.push('### 原始信源链接');
    for (const ref of story.sources) {
      lines.push(`- [${ref.source_name}：${ref.title}](${ref.url})`);
    }
  }
  return lines.join('\n').trim();
}
