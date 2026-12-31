/**
 * 移动端核心领域数据类型与外观偏好定义模块。
 *
 * 覆盖四大一级视图（读报、本期信源透视、往期报库、设置）、导读卡片流与翻牌精读双模式、
 * 出版铭牌、跨期历史脉络串读、剪报收藏夹及日夜纸媒主题/三档字号设置。
 */

export type EditionType = 'morning' | 'evening';
export type DimensionKey = 'headline' | 'intl_tech' | 'cn_tech' | 'intl_biz' | 'cn_biz';
export type ChannelFilter = 'all' | DimensionKey;
export type LLMProvider = 'google' | 'openai' | 'anthropic';
export type PrimaryTab = 'reader' | 'analytics' | 'archive' | 'settings';
export type ThemeMode = 'light' | 'dark' | 'system';
export type FontScale = 'compact' | 'standard' | 'relaxed';
export type ReaderEntryMode = 'feed' | 'deck';

export interface SourceRef {
  source_name: string;
  title: string;
  url: string;
  published_at: string;
}

export interface CompiledStory {
  id: string;
  dimension: DimensionKey;
  followup_tag: '' | '续报' | '补报';
  dateline: string;
  headline: string;
  brief?: string;
  significance_score?: number;
  paragraphs: string[];
  entities?: string[];
  visual_html: string;
  sources: SourceRef[];
}

export interface OrderedStoryItem {
  story: CompiledStory;
  index: number;
  serial: string;
}

export interface FilteredItemAudit {
  title: string;
  source_name: string;
  url: string;
  reason: string;
}

export interface EditionColophon {
  extractor_model: string;
  editor_model: string;
  llm_calls: number;
  input_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  estimated_cost_jpy: number;
  compile_duration_sec: number;
}

export interface EditionSummary {
  id: string;
  edition_type: EditionType;
  issue_date: string;
  title: string;
  window_label: string;
  created_at: string;
  story_count: number;
  page_count: number;
  pdf_filename: string;
}

export interface NewspaperEdition extends EditionSummary {
  window_start: string;
  window_end: string;
  total_raw_count: number;
  colophon?: EditionColophon;
  stories: CompiledStory[];
  filtered_items: FilteredItemAudit[];
}

export interface StorySearchHit {
  edition_id: string;
  edition_title: string;
  edition_type: EditionType;
  issue_date: string;
  story_id: string;
  dimension: DimensionKey;
  followup_tag: '' | '续报' | '补报';
  dateline: string;
  headline: string;
  excerpt: string;
}

export interface BookmarkedClipping {
  key: string;
  edition_id: string;
  edition_title: string;
  issue_date: string;
  story_id: string;
  dimension: DimensionKey;
  dateline: string;
  headline: string;
  excerpt: string;
  paragraphs: string[];
  sources: SourceRef[];
  saved_at: string;
}

export interface ReaderPreferences {
  themeMode: ThemeMode;
  fontScale: FontScale;
  defaultEntryMode: ReaderEntryMode;
}

export interface SourceConfig {
  id: string;
  name: string;
  category: string;
  region: 'cn' | 'global';
  fetch_mode: 'rss' | 'html_list' | 'wewe_rss';
  url: string;
  authority_tier: number;
  use_proxy: boolean;
  is_ai_only: boolean;
  enabled: boolean;
  last_fetched_at: string | null;
  last_error: string;
  recent_count: number;
}

export interface SlotModelConfig {
  provider: LLMProvider;
  model: string;
  thinking_level: string;
  base_url: string;
  api_key_override: string;
}

export interface RuntimeLLMSettings {
  extractor: SlotModelConfig;
  editor: SlotModelConfig;
  embedding_provider: 'none' | 'google' | 'openai';
  embedding_model: string;
}

export interface JobStatus {
  running: boolean;
  stage: string;
  last_edition_id: string;
  last_error: string;
  updated_at: string;
}

export interface ConnectionSettings {
  serverUrl: string;
  apiToken: string;
}

export const DIMENSION_META: Record<DimensionKey, { cn: string; shortCn: string; en: string }> = {
  headline: { cn: '头版重磅', shortCn: '头版', en: 'LEAD REPORTS' },
  intl_tech: { cn: '国际 · 技术', shortCn: '国际技术', en: 'GLOBAL / TECH' },
  cn_tech: { cn: '国内 · 技术', shortCn: '国内技术', en: 'CHINA / TECH' },
  intl_biz: { cn: '国际 · 金融与商业', shortCn: '国际商业', en: 'GLOBAL / MARKETS' },
  cn_biz: { cn: '国内 · 金融与政策', shortCn: '国内政商', en: 'CHINA / POLICY' },
};

/**
 * 按早报或晚报类型返回对应的四象限镜像阅读动线顺序。
 */
export function getDimensionOrder(type: EditionType): DimensionKey[] {
  if (type === 'morning') {
    return ['headline', 'intl_tech', 'cn_tech', 'intl_biz', 'cn_biz'];
  }
  return ['headline', 'cn_tech', 'intl_tech', 'cn_biz', 'intl_biz'];
}

/**
 * 按早报或晚报标准动线拉平并生成带刊内连续编号的有序报道数组。
 */
export function buildOrderedEditionStories(edition: NewspaperEdition): OrderedStoryItem[] {
  const ordered: OrderedStoryItem[] = [];
  for (const dim of getDimensionOrder(edition.edition_type)) {
    for (const st of edition.stories) {
      if (st.dimension === dim) {
        const index = ordered.length;
        ordered.push({
          story: st,
          index,
          serial: String(index + 1).padStart(2, '0'),
        });
      }
    }
  }
  return ordered;
}

/**
 * 判断报道内联可视化片段属于矢量图表还是报刊三线表。
 */
export function detectVisualBadgeLabel(visualHtml: string): '' | '图表' | '三线表' {
  if (!visualHtml) return '';
  if (visualHtml.includes('<table') || visualHtml.includes('three-line-table')) {
    return '三线表';
  }
  return '图表';
}

/**
 * 在历史索引中查找当前期刊对应的早报或晚报（优先同日期另一刊，其次最近一期异类刊）。
 */
export function findCounterpartEdition(
  current: NewspaperEdition | null,
  indexList: EditionSummary[]
): EditionSummary | null {
  if (!current) return null;
  const targetType = current.edition_type === 'morning' ? 'evening' : 'morning';
  const sameDay = indexList.find(
    (item) =>
      item.issue_date === current.issue_date &&
      item.edition_type === targetType &&
      item.id !== current.id
  );
  if (sameDay) return sameDay;
  return (
    indexList.find(
      (item) => item.edition_type === targetType && item.id !== current.id
    ) || null
  );
}

/**
 * 清洗电头字符串尾部重复附带的「· 续报」或「· 补报」后缀，避免与独立徽章重复渲染。
 */
export function cleanStoryDateline(dateline: string): string {
  return dateline.replace(/\s*[·•]\s*(续报|补报)\s*$/u, '').trim();
}
