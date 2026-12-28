/**
 * 应用与编务设置中心视图组件（Tab 4：设置）。
 *
 * 采用顶部分段子导航将配置收纳为三个工作台：
 * 1. 「阅读与连接」：默认首屏模式（导读卡片流 / 翻牌精读舱）、日夜纸媒主题、三档字号预览、离线预缓存最近 7 期及服务器配对。
 * 2. 「全局信源开关」：管理 38+ 内置核心源与公众号源的启停、健康巡检及自定义新增。
 * 3. 「模型与加印台」：委托 ModelPressroomSection 承载多厂商模型热切换与早晚报手动加印。
 */

import { useEffect, useState } from 'react';
import type {
  ConnectionSettings,
  FontScale,
  NewspaperEdition,
  ReaderEntryMode,
  ReaderPreferences,
  ThemeMode,
} from '../types';
import {
  checkServerHealth,
  fetchEditionById,
  fetchEditionList,
} from '../services/api';
import { cacheEditionOffline, listCachedEditions } from '../services/offlineStore';
import { SourceManager } from './SourceManager';
import { ModelPressroomSection } from './ModelPressroomSection';

interface SettingsViewProps {
  conn: ConnectionSettings;
  prefs: ReaderPreferences;
  currentEdition: NewspaperEdition | null;
  onUpdatePrefs: (next: ReaderPreferences) => void;
  onSaveConn: (next: ConnectionSettings) => void;
  onPublishedNewEdition: (editionId: string) => void;
}

/**
 * 渲染三栏分区的设置与编务工作台。
 */
export function SettingsView({
  conn,
  prefs,
  currentEdition,
  onUpdatePrefs,
  onSaveConn,
  onPublishedNewEdition,
}: SettingsViewProps) {
  const [subTab, setSubTab] = useState<'reading' | 'sources' | 'models'>('reading');

  const [serverUrl, setServerUrl] = useState(conn.serverUrl);
  const [apiToken, setApiToken] = useState(conn.apiToken);
  const [connMsg, setConnMsg] = useState('');

  const [cachedCount, setCachedCount] = useState(0);
  const [prefetchMsg, setPrefetchMsg] = useState('');

  useEffect(() => {
    listCachedEditions().then((list) => setCachedCount(list.length));
  }, [currentEdition?.id]);

  /**
   * 保存并校验服务器连接地址与访问密钥。
   */
  async function handleSaveConnection(e: React.FormEvent) {
    e.preventDefault();
    const next: ConnectionSettings = {
      serverUrl: serverUrl.trim().replace(/\/+$/, ''),
      apiToken: apiToken.trim(),
    };
    onSaveConn(next);
    setConnMsg('正在检测服务器连通性...');
    try {
      const health = await checkServerHealth(next);
      setConnMsg(
        `连接成功：在线信源 ${health.sources_total} 个 · 已出刊 ${health.editions_total} 期`
      );
    } catch (err) {
      setConnMsg(err instanceof Error ? err.message : '连接服务器失败');
    }
  }

  /**
   * 一键预下载最近 7 期完整早晚报至手机本地 IndexedDB，供长途地铁或飞行断网阅读。
   */
  async function handlePrefetchRecentEditions() {
    setPrefetchMsg('正在同步最近 7 期完整早晚报图文与图表到本地离线库...');
    try {
      const list = await fetchEditionList(conn);
      for (const summary of list.slice(0, 7)) {
        const full = await fetchEditionById(conn, summary.id);
        await cacheEditionOffline(full);
      }
      const allCached = await listCachedEditions();
      setCachedCount(allCached.length);
      setPrefetchMsg(`离线同步完成：手机本地现已完整缓存 ${allCached.length} 期报纸`);
    } catch (err) {
      setPrefetchMsg(err instanceof Error ? err.message : '预缓存失败，请核对连接状态');
    }
  }

  return (
    <section className="max-w-2xl mx-auto px-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-28 space-y-5 text-xs">
      <div className="border-t-[3px] border-[var(--accent-red)] pt-2.5 pb-3 border-b border-[var(--border-rule)]">
        <div className="text-[10.5px] font-bold tracking-widest text-[var(--accent-red)]">
          PREFERENCES & PRESSROOM · 阅读与编务中心
        </div>
        <h1 className="newspaper-serif text-xl font-bold text-[var(--text-ink)] mt-1">
          应用设置与总编控制台
        </h1>
      </div>

      <div className="grid grid-cols-3 border border-[var(--border-rule)] bg-[var(--bg-elevated)] font-semibold">
        {(
          [
            ['reading', '阅读与连接'],
            ['sources', '全局信源开关'],
            ['models', '模型与加印台'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`min-h-[44px] ${
              subTab === key
                ? 'bg-[var(--text-ink)] text-[var(--bg-paper)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'reading' && (
        <div className="space-y-6">
          <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-4">
            <div>
              <div className="font-bold text-[var(--text-ink)] mb-2">
                读报首屏默认视图
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['feed', '导读卡片流（速扫全局）'],
                    ['deck', '翻牌精读舱（单卡连翻）'],
                  ] as [ReaderEntryMode, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdatePrefs({ ...prefs, defaultEntryMode: mode })}
                    className={`min-h-[42px] border font-medium ${
                      prefs.defaultEntryMode === mode
                        ? 'border-[var(--accent-red)] text-[var(--accent-red)] bg-[var(--accent-red-soft)] font-bold'
                        : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="font-bold text-[var(--text-ink)] mb-2">
                纸媒明暗主题（联动系统状态栏）
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['light', '日间冷灰纸'],
                    ['dark', '夜间深墨底'],
                    ['system', '跟随系统'],
                  ] as [ThemeMode, string][]
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onUpdatePrefs({ ...prefs, themeMode: mode })}
                    className={`min-h-[42px] border font-medium ${
                      prefs.themeMode === mode
                        ? 'border-[var(--accent-red)] text-[var(--accent-red)] bg-[var(--accent-red-soft)] font-bold'
                        : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="font-bold text-[var(--text-ink)] mb-2">正文字号与行距阶梯</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['compact', '紧凑 (14.5px)'],
                    ['standard', '标准 (16px)'],
                    ['relaxed', '舒朗 (17.5px)'],
                  ] as [FontScale, string][]
                ).map(([scale, label]) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => onUpdatePrefs({ ...prefs, fontScale: scale })}
                    className={`min-h-[42px] border font-medium ${
                      prefs.fontScale === scale
                        ? 'border-[var(--accent-red)] text-[var(--accent-red)] bg-[var(--accent-red-soft)] font-bold'
                        : 'border-[var(--border-rule)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="story-body-copy mt-3 p-2.5 bg-[var(--bg-paper)] border border-[var(--border-hairline)]">
                排版预览：千问发布 Qwen4-35B-A3B 开源权重，原生上下文长度为 100 万 Token。
              </p>
            </div>
          </div>

          <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-[var(--text-ink)]">地铁/高铁离线报库缓存</div>
                <div className="tabular-nums text-[var(--text-muted)] mt-0.5">
                  手机本地已完整缓存 {cachedCount} 期早晚报
                </div>
              </div>
              <button
                type="button"
                onClick={handlePrefetchRecentEditions}
                className="min-h-[42px] px-3 font-semibold border border-[var(--text-ink)] text-[var(--text-ink)]"
              >
                预缓存最近 7 期
              </button>
            </div>
            {prefetchMsg && <div className="text-[var(--accent-red)]">{prefetchMsg}</div>}
          </div>

          <form
            onSubmit={handleSaveConnection}
            className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-3"
          >
            <div className="font-bold text-[var(--text-ink)]">私人情报服务器连接配对</div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">服务器地址</label>
              <input
                type="url"
                required
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="http://<YOUR_SERVER_IP>:8787"
                className="w-full min-h-[42px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-[var(--text-muted)] mb-1">
                访问保护密钥（APP_API_TOKEN）
              </label>
              <input
                type="password"
                required
                value={apiToken}
                onChange={(e) => setApiToken(e.target.value)}
                placeholder="输入服务端 .env 中的 APP_API_TOKEN"
                className="w-full min-h-[42px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-3 text-sm"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[var(--text-secondary)]">{connMsg}</span>
              <button
                type="submit"
                className="min-h-[42px] bg-[var(--text-ink)] text-[var(--bg-paper)] px-4 font-semibold shrink-0"
              >
                保存并测试
              </button>
            </div>
          </form>
        </div>
      )}

      {subTab === 'sources' && <SourceManager conn={conn} />}

      {subTab === 'models' && (
        <ModelPressroomSection
          conn={conn}
          currentEdition={currentEdition}
          onPublishedNewEdition={onPublishedNewEdition}
        />
      )}
    </section>
  );
}
