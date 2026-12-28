/**
 * 服务端 REST API 通信客户端模块。
 *
 * 统一封装 Bearer Token 鉴权、期刊同步、跨期全文报道搜索、
 * 关联事件历史脉络查询、信源开关与三槽位大模型热切换请求。
 */

import type {
  ConnectionSettings,
  EditionSummary,
  EditionType,
  JobStatus,
  NewspaperEdition,
  RuntimeLLMSettings,
  SourceConfig,
  StorySearchHit,
} from '../types';

/**
 * 发起带 Bearer Token 鉴权与超时控制的通用 JSON 请求。
 */
async function requestJson<T>(
  conn: ConnectionSettings,
  path: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<T> {
  if (!conn.serverUrl) {
    throw new Error('请先在设置页填写服务器地址');
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    };
    if (conn.apiToken) {
      headers.Authorization = `Bearer ${conn.apiToken}`;
    }
    const resp = await fetch(`${conn.serverUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      signal: controller.signal,
    });
    if (resp.status === 401) {
      throw new Error('访问密钥（Token）校验未通过，请在设置页核对');
    }
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`服务响应异常 (${resp.status}): ${errBody.slice(0, 120)}`);
    }
    return (await resp.json()) as T;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('拉取超时，请检查网络连通性后点击刷新重试');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * 探测服务端健康状态与期刊/信源统计概览。
 */
export async function checkServerHealth(
  conn: ConnectionSettings
): Promise<{ status: string; sources_total: number; editions_total: number }> {
  return requestJson(conn, '/api/health', {}, 8000);
}

/**
 * 拉取最新出刊的一期完整报纸数据（含长刊大 JSON 宽松超时保护）。
 */
export async function fetchLatestEdition(
  conn: ConnectionSettings
): Promise<NewspaperEdition | null> {
  return requestJson<NewspaperEdition | null>(conn, '/api/editions/latest', {}, 45000);
}

/**
 * 拉取往期早晚报摘要列表。
 */
export async function fetchEditionList(
  conn: ConnectionSettings,
  query = ''
): Promise<EditionSummary[]> {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  return requestJson<EditionSummary[]>(conn, `/api/editions${qs}`);
}

/**
 * 按指定期刊 ID 拉取完整报纸正文、内联矢量图表与出版铭牌数据。
 */
export async function fetchEditionById(
  conn: ConnectionSettings,
  editionId: string
): Promise<NewspaperEdition> {
  return requestJson<NewspaperEdition>(
    conn,
    `/api/editions/${encodeURIComponent(editionId)}`,
    {},
    45000
  );
}

/**
 * 跨全部往期报纸检索包含指定关键词的具体报道条目与首段摘要。
 */
export async function searchArchiveStories(
  conn: ConnectionSettings,
  query: string
): Promise<StorySearchHit[]> {
  return requestJson<StorySearchHit[]>(
    conn,
    `/api/stories/search?q=${encodeURIComponent(query.trim())}&limit=35`
  );
}

/**
 * 按实体或主题词查询往期关联报道历史时间线（排除当前正在阅读的本篇报道）。
 */
export async function fetchStoryTimeline(
  conn: ConnectionSettings,
  terms: string[],
  excludeEditionId: string,
  excludeStoryId: string
): Promise<StorySearchHit[]> {
  const joined = terms.map((t) => t.trim()).filter(Boolean).join(',');
  return requestJson<StorySearchHit[]>(
    conn,
    `/api/stories/timeline?terms=${encodeURIComponent(joined)}&exclude_edition=${encodeURIComponent(
      excludeEditionId
    )}&exclude_story=${encodeURIComponent(excludeStoryId)}`
  );
}

/**
 * 构造指定期刊原版 A4 印刷级 PDF 的带鉴权直接下载 URL。
 */
export function buildEditionPdfUrl(conn: ConnectionSettings, editionId: string): string {
  const tokenParam = encodeURIComponent(conn.apiToken);
  return `${conn.serverUrl}/api/editions/${encodeURIComponent(editionId)}/pdf?token=${tokenParam}`;
}

/**
 * 手动触发服务端立即采集并编发一期早报或晚报。
 */
export async function triggerImmediatePublish(
  conn: ConnectionSettings,
  editionType: EditionType,
  collectFirst = true
): Promise<{ accepted: boolean }> {
  return requestJson(conn, '/api/editions/trigger', {
    method: 'POST',
    body: JSON.stringify({ edition_type: editionType, collect_first: collectFirst }),
  });
}

/**
 * 查询服务端后台编发任务的实时执行阶段与完成状态。
 */
export async function fetchJobStatus(conn: ConnectionSettings): Promise<JobStatus> {
  return requestJson<JobStatus>(conn, '/api/jobs/status', {}, 8000);
}

/**
 * 获取服务端注册的全部国内外新闻信源与健康状态。
 */
export async function fetchSources(conn: ConnectionSettings): Promise<SourceConfig[]> {
  return requestJson<SourceConfig[]>(conn, '/api/sources');
}

/**
 * 切换单个信源的启用或停用开关。
 */
export async function updateSourceEnabled(
  conn: ConnectionSettings,
  sourceId: string,
  enabled: boolean
): Promise<SourceConfig> {
  return requestJson<SourceConfig>(conn, `/api/sources/${encodeURIComponent(sourceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

/**
 * 新增一个自定义 RSS 或网页列表信源。
 */
export async function createCustomSource(
  conn: ConnectionSettings,
  payload: {
    name: string;
    category: string;
    region: 'cn' | 'global';
    fetch_mode: 'rss' | 'html_list';
    url: string;
    use_proxy: boolean;
    is_ai_only: boolean;
  }
): Promise<SourceConfig> {
  return requestJson<SourceConfig>(conn, '/api/sources', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/**
 * 删除指定的自定义或内置信源。
 */
export async function deleteSourceById(conn: ConnectionSettings, sourceId: string): Promise<void> {
  await requestJson(conn, `/api/sources/${encodeURIComponent(sourceId)}`, {
    method: 'DELETE',
  });
}

/**
 * 触发服务端立即对所有已启用信源执行一次并发抓取巡检。
 */
export async function triggerSourceCollection(
  conn: ConnectionSettings
): Promise<{ total_sources: number; succeeded_sources: number; inserted_articles: number }> {
  return requestJson(conn, '/api/sources/collect', { method: 'POST' }, 120000);
}

/**
 * 获取服务端当前激活的三槽位大模型配置及各厂商环境变量密钥状态。
 */
export async function fetchLLMSettings(conn: ConnectionSettings): Promise<{
  runtime: RuntimeLLMSettings;
  env_keys_configured: Record<string, boolean>;
}> {
  return requestJson(conn, '/api/settings/llm');
}

/**
 * 热更新服务端三槽位大模型（Google / OpenAI / Anthropic）提供商与思考力度配置。
 */
export async function saveLLMSettings(
  conn: ConnectionSettings,
  cfg: RuntimeLLMSettings
): Promise<RuntimeLLMSettings> {
  return requestJson<RuntimeLLMSettings>(conn, '/api/settings/llm', {
    method: 'PUT',
    body: JSON.stringify(cfg),
  });
}
