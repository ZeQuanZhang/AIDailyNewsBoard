/**
 * 安卓私人报刊客户端顶层应用容器模块。
 *
 * 统筹管理：
 * 1. 日夜纸媒主题、安卓系统状态栏反色同步与三档字号阶梯的全局注入。
 * 2. 读报主视图原地保活与跨 Tab 独立滚动条记忆（切回读报精准停在原位、切至其余 Tab 置顶不切顶栏）。
 * 3. 单篇沉浸精读页自动隐藏底部一级导航栏，消除双底栏堆叠；联动小米 HyperOS 边缘侧滑返回栈。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BookmarkedClipping, CompiledStory, ConnectionSettings, DimensionKey,
  EditionSummary, NewspaperEdition, PrimaryTab, ReaderEntryMode, ReaderPreferences,
} from './types';
import { findCounterpartEdition } from './types';
import { fetchEditionById, fetchEditionList, fetchLatestEdition } from './services/api';
import {
  cacheEditionOffline, getCachedEdition, listCachedEditions, loadClippings,
  loadConnectionSettings, loadReaderPreferences, loadReadStorySet, markStoryAsRead,
  saveConnectionSettings, saveReaderPreferences, toggleStoryClipping,
} from './services/offlineStore';
import {
  subscribeNativeBackButton, syncNativeStatusBar, triggerLightHaptic,
} from './services/nativeBridge';
import { Masthead } from './components/Masthead';
import { EditionReader } from './components/EditionReader';
import { SourceAnalyticsView } from './components/SourceAnalyticsView';
import { ArchiveView } from './components/ArchiveView';
import { SettingsView } from './components/SettingsView';
import { BottomNav } from './components/BottomNav';

/**
 * 渲染 AI观察日报 主应用容器。
 */
export function App() {
  const [conn, setConn] = useState<ConnectionSettings>(() => loadConnectionSettings());
  const [prefs, setPrefs] = useState<ReaderPreferences>(() => loadReaderPreferences());
  const [activeTab, setActiveTab] = useState<PrimaryTab>('reader');
  const [readerViewMode, setReaderViewMode] = useState<ReaderEntryMode>(
    () => loadReaderPreferences().defaultEntryMode
  );
  const [tocOpen, setTocOpen] = useState(false);

  const [edition, setEdition] = useState<NewspaperEdition | null>(null);
  const [editionIndex, setEditionIndex] = useState<EditionSummary[]>([]);
  const [isOffline, setIsOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [exitToast, setExitToast] = useState(false);

  const [readSet, setReadSet] = useState<Set<string>>(() => loadReadStorySet());
  const [clippings, setClippings] = useState<BookmarkedClipping[]>(() => loadClippings());
  const [progressPct, setProgressPct] = useState(0);
  const [activeDimension, setActiveDimension] = useState<DimensionKey>('headline');
  const [focusStoryId, setFocusStoryId] = useState('');

  const readerBackRef = useRef<(() => boolean) | null>(null);
  const activeTabRef = useRef<PrimaryTab>(activeTab);
  activeTabRef.current = activeTab;
  const savedReaderScrollYRef = useRef<number>(0);

  /**
   * 切换底部四大一级 Tab，独立保存并恢复「读报」视图的纵向滚动偏移量。
   */
  const switchPrimaryTab = useCallback((nextTab: PrimaryTab) => {
    const prevTab = activeTabRef.current;
    if (prevTab === nextTab) return;
    if (prevTab === 'reader') {
      savedReaderScrollYRef.current = window.scrollY;
    }
    setActiveTab(nextTab);
    window.requestAnimationFrame(() => {
      if (nextTab === 'reader') {
        window.scrollTo({ top: savedReaderScrollYRef.current, behavior: 'instant' });
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-font-scale', prefs.fontScale);

    /**
     * 解析当前明暗主题并同步更新 DOM 属性与安卓原生状态栏配色。
     */
    function applyTheme() {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const resolved: 'light' | 'dark' =
        prefs.themeMode === 'system'
          ? prefersDark
            ? 'dark'
            : 'light'
          : prefs.themeMode;
      root.setAttribute('data-theme', resolved);
      void syncNativeStatusBar(resolved);
    }

    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [prefs.fontScale, prefs.themeMode]);

  useEffect(() => {
    /**
     * 显示两秒的「再侧滑一次退出」轻提示。
     */
    function handleExitToast() {
      setExitToast(true);
      window.setTimeout(() => setExitToast(false), 1900);
    }

    window.addEventListener('ai-observer-exit-toast', handleExitToast);
    const unsubscribe = subscribeNativeBackButton(() => {
      if (activeTabRef.current === 'reader' && readerBackRef.current) {
        if (readerBackRef.current()) {
          return true;
        }
      }
      if (activeTabRef.current !== 'reader') {
        switchPrimaryTab('reader');
        return true;
      }
      return false;
    });

    return () => {
      window.removeEventListener('ai-observer-exit-toast', handleExitToast);
      unsubscribe();
    };
  }, [switchPrimaryTab]);

  /**
   * 离线优先秒开本地缓存最新刊，再向服务端拉取最新完整早/晚报与历史索引。
   */
  const syncLatestData = useCallback(
    async (activeConn: ConnectionSettings, isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg('');

      const cachedList = await listCachedEditions();
      if (!isManualRefresh && cachedList.length > 0) {
        setEditionIndex(cachedList);
        const latestCached = await getCachedEdition(cachedList[0].id);
        if (latestCached) {
          setEdition(latestCached);
          setLoading(false);
        }
      }

      if (!activeConn.serverUrl || !activeConn.apiToken) {
        setLoading(false);
        setRefreshing(false);
        if (cachedList.length === 0) {
          setErrorMsg('首次使用请点击底部「设置」填入自建服务器地址与访问保护密钥');
        }
        return;
      }

      try {
        const [remoteLatest, remoteList] = await Promise.all([
          fetchLatestEdition(activeConn),
          fetchEditionList(activeConn),
        ]);
        setEditionIndex(remoteList);
        if (remoteLatest) {
          await cacheEditionOffline(remoteLatest);
          setEdition(remoteLatest);
        }
        setIsOffline(false);
      } catch (err) {
        if (cachedList.length > 0) {
          setIsOffline(true);
        } else {
          setErrorMsg(err instanceof Error ? err.message : '无法连接私人情报服务器');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    void syncLatestData(conn, false);
  }, [conn, syncLatestData]);

  /**
   * 切换到指定早报或晚报，并可选直达具体某篇报道。
   */
  const openEditionAndOptionalStory = useCallback(
    async (editionId: string, targetStoryId = '') => {
      savedReaderScrollYRef.current = 0;
      switchPrimaryTab('reader');
      if (!targetStoryId) {
        setReaderViewMode(prefs.defaultEntryMode);
      }
      if (edition?.id === editionId) {
        if (targetStoryId) setFocusStoryId(targetStoryId);
        return;
      }

      const cached = await getCachedEdition(editionId);
      if (cached) {
        setEdition(cached);
        if (targetStoryId) setFocusStoryId(targetStoryId);
      }

      try {
        const remote = await fetchEditionById(conn, editionId);
        await cacheEditionOffline(remote);
        setEdition(remote);
        setIsOffline(false);
        if (targetStoryId) setFocusStoryId(targetStoryId);
      } catch {
        if (cached) setIsOffline(true);
      }
    },
    [conn, edition?.id, prefs.defaultEntryMode, switchPrimaryTab]
  );

  /**
   * 平滑滚动到导读卡片流的指定四象限版面锚点。
   */
  function handleJumpDimension(dim: DimensionKey) {
    setActiveDimension(dim);
    const el = document.getElementById(`dim-${dim}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  /**
   * 接收读报引擎上报的实时阅读百分比与当前视口所在板块。
   */
  const handleProgressUpdate = useCallback((pct: number, activeDim: DimensionKey) => {
    setProgressPct(pct);
    setActiveDimension(activeDim);
  }, []);

  /**
   * 静默标记当前期刊内某篇报道为已读。
   */
  const handleMarkStoryRead = useCallback(
    (storyId: string) => {
      if (!edition) return;
      setReadSet((prev) => {
        const key = `${edition.id}:${storyId}`;
        if (prev.has(key)) return prev;
        return markStoryAsRead(edition.id, storyId);
      });
    },
    [edition]
  );

  /**
   * 切换单篇报道的剪报收藏状态。
   */
  function handleToggleClipping(story: CompiledStory) {
    if (!edition) return;
    setClippings(toggleStoryClipping(edition, story));
  }

  /**
   * 从剪报夹中按唯一键移除一条剪报记录。
   */
  function handleRemoveClippingKey(key: string) {
    const next = clippings.filter((c) => c.key !== key);
    localStorage.setItem('ai_observer_clippings_v1', JSON.stringify(next));
    setClippings(next);
  }

  /**
   * 更新并持久化日夜主题、正文字号或默认首屏视图偏好。
   */
  function handleUpdatePrefs(next: ReaderPreferences) {
    const prevEntry = prefs.defaultEntryMode;
    saveReaderPreferences(next);
    setPrefs(next);
    if (next.defaultEntryMode !== prevEntry) {
      setReaderViewMode(next.defaultEntryMode);
    }
  }

  /**
   * 更新并持久化服务器连接凭据。
   */
  function handleSaveConn(next: ConnectionSettings) {
    setConn(saveConnectionSettings(next));
  }

  const counterpartEdition = useMemo(
    () => findCounterpartEdition(edition, editionIndex),
    [edition, editionIndex]
  );

  const hideBottomNav = activeTab === 'reader' && readerViewMode === 'deck' && Boolean(edition);

  return (
    <div className="min-h-screen bg-[var(--bg-paper)] text-[var(--text-ink)]">
      <div className={activeTab === 'reader' ? 'block' : 'hidden'}>
        <Masthead
          edition={edition}
          counterpartEdition={counterpartEdition}
          conn={conn}
          isOfflineMode={isOffline}
          refreshing={refreshing}
          viewMode={readerViewMode}
          progressPct={progressPct}
          activeDimension={activeDimension}
          readSet={readSet}
          onSelectEdition={(id) => {
            void triggerLightHaptic();
            void openEditionAndOptionalStory(id);
          }}
          onRefreshLatest={() => {
            void triggerLightHaptic();
            void syncLatestData(conn, true);
          }}
          onOpenToc={() => {
            void triggerLightHaptic();
            setTocOpen(true);
          }}
          onJumpDimension={handleJumpDimension}
        />

        {loading && !edition && (
          <div className="max-w-2xl mx-auto px-4 py-20 text-center text-xs text-[var(--text-muted)]">
            正在同步《AI观察》最新早晚报期刊...
          </div>
        )}

        {!loading && !edition && (
          <div className="max-w-2xl mx-auto px-4 py-20 text-center space-y-4">
            <p className="newspaper-serif text-base text-[var(--text-ink)]">
              {errorMsg || '服务器当前尚无已发期刊'}
            </p>
            <button
              type="button"
              onClick={() => switchPrimaryTab('settings')}
              className="min-h-[44px] text-xs font-semibold text-white bg-[var(--accent-red)] px-5"
            >
              前往设置配对服务器或手动加印
            </button>
          </div>
        )}

        {edition && (
          <EditionReader
            edition={edition}
            conn={conn}
            viewMode={readerViewMode}
            onChangeViewMode={setReaderViewMode}
            tocOpen={tocOpen}
            onSetTocOpen={setTocOpen}
            readSet={readSet}
            clippings={clippings}
            focusStoryId={focusStoryId}
            onClearFocusStory={() => setFocusStoryId('')}
            onMarkRead={handleMarkStoryRead}
            onToggleClipping={handleToggleClipping}
            onJumpCrossEditionStory={(edId, stId) =>
              void openEditionAndOptionalStory(edId, stId)
            }
            onProgressUpdate={handleProgressUpdate}
            backHandlerRef={readerBackRef}
          />
        )}
      </div>

      {activeTab === 'analytics' && (
        <SourceAnalyticsView
          edition={edition}
          onJumpToStory={(storyId) => {
            if (edition) {
              void openEditionAndOptionalStory(edition.id, storyId);
            }
          }}
        />
      )}

      {activeTab === 'archive' && (
        <ArchiveView
          conn={conn}
          initialEditions={editionIndex}
          currentEditionId={edition?.id || ''}
          readSet={readSet}
          clippings={clippings}
          onSelectEdition={(id) => void openEditionAndOptionalStory(id)}
          onJumpCrossEditionStory={(edId, stId) =>
            void openEditionAndOptionalStory(edId, stId)
          }
          onRemoveClippingKey={handleRemoveClippingKey}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          conn={conn}
          prefs={prefs}
          currentEdition={edition}
          onUpdatePrefs={handleUpdatePrefs}
          onSaveConn={handleSaveConn}
          onPublishedNewEdition={(newId) => void openEditionAndOptionalStory(newId)}
        />
      )}

      {exitToast && (
        <div className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 bg-[var(--text-ink)] text-[var(--bg-paper)] text-xs font-medium shadow-lg whitespace-nowrap">
          再侧滑一次退出《AI观察日报》
        </div>
      )}

      {!hideBottomNav && (
        <BottomNav
          activeTab={activeTab}
          clippingCount={clippings.length}
          onChangeTab={(nextTab) => {
            void triggerLightHaptic();
            switchPrimaryTab(nextTab);
          }}
        />
      )}
    </div>
  );
}
