/**
 * 抖音式极简薄底栏（52px + 顶部 2px 朱砂红全刊进度细线）四大一级导航组件。
 *
 * 对应四个核心任务域：读报 / 信源 / 往期 / 设置；在读报页顶部紧贴 2px 进度线，全程保持单层底栏无叠罗汉。
 */

import type { PrimaryTab } from '../types';
import { ArchiveShelfIcon, NewspaperIcon, SlidersIcon, SourceDistIcon } from './Icons';

interface BottomNavProps {
  activeTab: PrimaryTab;
  clippingCount: number;
  editionProgressPct: number;
  onChangeTab: (tab: PrimaryTab) => void;
}

/**
 * 渲染固定在屏幕底部的薄型四栏导航条与读报全刊进度细线。
 */
export function BottomNav({
  activeTab,
  clippingCount,
  editionProgressPct,
  onChangeTab,
}: BottomNavProps) {
  const navItems: {
    key: PrimaryTab;
    label: string;
    badge?: string;
    renderIcon: () => React.ReactNode;
  }[] = [
    {
      key: 'reader',
      label: '读报',
      renderIcon: () => <NewspaperIcon className="w-[19px] h-[19px]" />,
    },
    {
      key: 'analytics',
      label: '信源',
      renderIcon: () => <SourceDistIcon className="w-[19px] h-[19px]" />,
    },
    {
      key: 'archive',
      label: '往期',
      badge: clippingCount > 0 ? String(clippingCount) : undefined,
      renderIcon: () => <ArchiveShelfIcon className="w-[19px] h-[19px]" />,
    },
    {
      key: 'settings',
      label: '设置',
      renderIcon: () => <SlidersIcon className="w-[19px] h-[19px]" />,
    },
  ];

  return (
    <nav
      aria-label="主导航"
      className="fixed bottom-0 left-0 right-0 z-30 bg-[var(--bg-paper)] border-t border-[var(--border-hairline)] pb-[env(safe-area-inset-bottom)]"
    >
      {/* 抖音同款底部 2px 全刊进度细线（仅在读报页实时推进） */}
      {activeTab === 'reader' && editionProgressPct > 0 && (
        <div className="absolute -top-[1px] left-0 right-0 h-[2px] bg-[var(--border-hairline)] pointer-events-none">
          <div
            className="h-full bg-[var(--accent-red)] transition-[width] duration-200"
            style={{ width: `${Math.min(100, Math.max(0, editionProgressPct))}%` }}
          />
        </div>
      )}

      <div className="max-w-2xl mx-auto grid grid-cols-4">
        {navItems.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChangeTab(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative h-[52px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                isActive
                  ? 'text-[var(--accent-red)] font-bold'
                  : 'text-[var(--text-muted)] active:text-[var(--text-ink)]'
              }`}
            >
              <div className="relative">
                {item.renderIcon()}
                {item.badge && (
                  <span className="tabular-nums absolute -top-1 -right-2.5 px-1 min-w-[14px] h-[14px] text-[9px] leading-[14px] text-center font-bold bg-[var(--accent-red)] text-white rounded-full">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px]">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
