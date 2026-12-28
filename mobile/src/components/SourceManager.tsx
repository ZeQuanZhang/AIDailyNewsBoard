/**
 * 全局信源健康监控及增删开关管理子面板组件（嵌入于 Tab 4「设置」页内）。
 *
 * 采用双主题语义设计令牌，支持查看 38+ 内置核心源与 WeWe-RSS 公众号源健康状态、
 * 一键开启/停用、立即触发全源巡检以及新增自定义 RSS/网页列表信源。
 */

import { useEffect, useState } from 'react';
import type { ConnectionSettings, SourceConfig } from '../types';
import {
  createCustomSource,
  deleteSourceById,
  fetchSources,
  triggerSourceCollection,
  updateSourceEnabled,
} from '../services/api';

interface SourceManagerProps {
  conn: ConnectionSettings;
}

/**
 * 渲染全局采集信源健康控制台与自定义信源录入表单。
 */
export function SourceManager({ conn }: SourceManagerProps) {
  const [sources, setSources] = useState<SourceConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [sweeping, setSweeping] = useState(false);
  const [notice, setNotice] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newCategory, setNewCategory] = useState('自定义信源');
  const [newRegion, setNewRegion] = useState<'cn' | 'global'>('global');
  const [newMode, setNewMode] = useState<'rss' | 'html_list'>('rss');
  const [newProxy, setNewProxy] = useState(true);
  const [newAiOnly, setNewAiOnly] = useState(true);

  /**
   * 从服务端刷新全部信源配置与最近一次抓取状态。
   */
  async function reloadSources() {
    setLoading(true);
    try {
      const list = await fetchSources(conn);
      setSources(list);
      setNotice('');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '加载信源列表失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reloadSources();
  }, [conn.serverUrl, conn.apiToken]);

  /**
   * 切换指定信源的启用或停用状态。
   */
  async function handleToggle(src: SourceConfig) {
    try {
      const updated = await updateSourceEnabled(conn, src.id, !src.enabled);
      setSources((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '更新开关状态失败');
    }
  }

  /**
   * 立即触发服务端对所有已启用信源执行一次并发巡检入库。
   */
  async function handleSweepNow() {
    setSweeping(true);
    setNotice('正在并发巡检全部启用信源，预计耗时 20~50 秒...');
    try {
      const res = await triggerSourceCollection(conn);
      setNotice(
        `巡检完成：${res.succeeded_sources}/${res.total_sources} 个信源成功，新入库 ${res.inserted_articles} 篇原文`
      );
      await reloadSources();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '巡检执行失败');
    } finally {
      setSweeping(false);
    }
  }

  /**
   * 提交新增自定义 RSS 或网页列表信源。
   */
  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    try {
      const created = await createCustomSource(conn, {
        name: newName.trim(),
        category: newCategory.trim() || '自定义信源',
        region: newRegion,
        fetch_mode: newMode,
        url: newUrl.trim(),
        use_proxy: newProxy,
        is_ai_only: newAiOnly,
      });
      setSources((prev) => [created, ...prev]);
      setNewName('');
      setNewUrl('');
      setShowAddForm(false);
      setNotice(`已添加信源「${created.name}」`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '添加信源失败');
    }
  }

  /**
   * 删除用户新增的自定义信源。
   */
  async function handleDelete(src: SourceConfig) {
    try {
      await deleteSourceById(conn, src.id);
      setSources((prev) => prev.filter((s) => s.id !== src.id));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '删除信源失败');
    }
  }

  const grouped = sources.reduce<Record<string, SourceConfig[]>>((acc, item) => {
    const key = item.category || '其他';
    acc[key] = acc[key] || [];
    acc[key].push(item);
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-rule)]">
        <div className="text-xs text-[var(--text-secondary)] tabular-nums">
          已启用 {sources.filter((s) => s.enabled).length} / 共 {sources.length} 个采集源
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={sweeping}
            onClick={handleSweepNow}
            className="min-h-[36px] text-xs font-semibold text-[var(--text-ink)] border border-[var(--border-rule)] px-3 disabled:opacity-50"
          >
            {sweeping ? '巡检中...' : '立即巡检'}
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="min-h-[36px] text-xs font-semibold text-white bg-[var(--accent-red)] px-3"
          >
            {showAddForm ? '取消' : '+ 新增信源'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-2 text-xs bg-[var(--bg-elevated)] border-l-2 border-[var(--accent-red)] text-[var(--text-ink)]">
          {notice}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-2.5 text-xs"
        >
          <div className="font-bold text-[var(--text-ink)]">新增自定义 RSS / 网页列表信源</div>
          <input
            type="text"
            required
            placeholder="信源名称（如 Mistral Blog / 某研究专栏）"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="w-full min-h-[38px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-2.5 py-1.5"
          />
          <input
            type="url"
            required
            placeholder="RSS 订阅地址或新闻列表页 URL (https://...)"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            className="w-full min-h-[38px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-2.5 py-1.5"
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={newMode}
              onChange={(e) => setNewMode(e.target.value as 'rss' | 'html_list')}
              className="min-h-[38px] border border-[var(--border-rule)] px-2 bg-[var(--bg-paper)]"
            >
              <option value="rss">RSS / Atom</option>
              <option value="html_list">网页列表抓取</option>
            </select>
            <select
              value={newRegion}
              onChange={(e) => {
                const r = e.target.value as 'cn' | 'global';
                setNewRegion(r);
                setNewProxy(r === 'global');
              }}
              className="min-h-[38px] border border-[var(--border-rule)] px-2 bg-[var(--bg-paper)]"
            >
              <option value="global">国际信源</option>
              <option value="cn">国内信源</option>
            </select>
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="分组名"
              className="min-h-[38px] border border-[var(--border-rule)] px-2 bg-[var(--bg-paper)]"
            />
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-4 text-[var(--text-secondary)]">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newProxy}
                  onChange={(e) => setNewProxy(e.target.checked)}
                />
                <span>经代理通道</span>
              </label>
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newAiOnly}
                  onChange={(e) => setNewAiOnly(e.target.checked)}
                />
                <span>纯 AI 垂直源</span>
              </label>
            </div>
            <button
              type="submit"
              className="min-h-[36px] bg-[var(--text-ink)] text-[var(--bg-paper)] px-3.5 font-semibold"
            >
              保存信源
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 text-center text-xs text-[var(--text-muted)]">
          正在加载采集源健康状态...
        </div>
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([category, items]) => (
            <div key={category}>
              <div className="text-xs font-bold text-[var(--accent-red)] pb-1.5 border-b border-[var(--border-rule)]">
                {category}（{items.length}）
              </div>
              <ul className="divide-y divide-[var(--border-hairline)]">
                {items.map((src) => (
                  <li key={src.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-block w-2 h-2 rounded-full ${
                            !src.enabled
                              ? 'bg-slate-400'
                              : src.last_error
                                ? 'bg-[var(--accent-red)]'
                                : src.last_fetched_at
                                  ? 'bg-emerald-600'
                                  : 'bg-amber-500'
                          }`}
                        />
                        <span className="text-sm font-semibold text-[var(--text-ink)]">
                          {src.name}
                        </span>
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          {src.use_proxy ? '代理通道' : '直连通道'} · {src.fetch_mode}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {src.url}
                      </div>
                      {src.last_error ? (
                        <div className="text-[11px] text-[var(--accent-red)] mt-0.5">
                          抓取异常：{src.last_error}
                        </div>
                      ) : (
                        src.last_fetched_at && (
                          <div className="tabular-nums text-[11px] text-[var(--text-secondary)] mt-0.5">
                            最近一轮抓回 {src.recent_count} 篇
                          </div>
                        )
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {src.id.startsWith('custom-') && (
                        <button
                          type="button"
                          onClick={() => handleDelete(src)}
                          className="min-h-[36px] px-2 text-[11px] text-[var(--text-muted)]"
                        >
                          删除
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggle(src)}
                        className={`min-h-[36px] text-xs px-3 border ${
                          src.enabled
                            ? 'border-[var(--text-ink)] bg-[var(--text-ink)] text-[var(--bg-paper)]'
                            : 'border-[var(--border-rule)] text-[var(--text-muted)]'
                        }`}
                      >
                        {src.enabled ? '已启用' : '已停用'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
