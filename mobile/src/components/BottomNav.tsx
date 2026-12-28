/**
 * 符合安卓单手拇指热区（>=56dp 触控高度 + 底部安全区适配）的四大一级导航栏组件。
 *
 * 对应四个核心任务域：
 * 1. 读报（当期报纸正文阅读）
 * 2. 信源分布（当期情报信源贡献与多源交叉印证透视）
 * 3. 往期报库（历史期刊书架、跨期深度全文搜索与我的剪报）
 * 4. 设置（阅读字号/深色主题、全局信源开关与大模型热切换）
 */

import type { PrimaryTab } from '../types';
import { ArchiveShelfIcon, NewspaperIcon, SlidersIcon, SourceDistIcon } from './Icons';

interface BottomNavProps {
  activeTab: PrimaryTab;
  clippingCount: number;
  onChangeTab: (tab: PrimaryTab) => void;
}

/**
 * 渲染固定在屏幕底部的纸媒极简四栏导航条。
 */
export function BottomNav({ activeTab, clippingCount, onChangeTab }: BottomNavProps) {
  const navItems: {
    key: PrimaryTab;
    label: string;
    badge?: string;
    renderIcon: (active: boolean) => React.ReactNode;
  }[] = [
    {
      key: 'reader',
      label: '读报',
      renderIcon: () => <NewspaperIcon className="w-5 h-5" />,
    },
    {
      key: 'analytics',
      label: '信源分布',
      renderIcon: () => <SourceDistIcon className="w-5 h-5" />,
    },
    {
      key: 'archive',
      label: '往期报库',
      badge: clippingCount > 0 ? String(clippingCount) : undefined,
      renderIcon: () => <ArchiveShelfIcon className="w-5 h-5" />,
    },
    {
      key: 'settings',
      label: '设置',
      renderIcon: () => <SlidersIcon className="w-5 h-5" />,
    },
  ];

  return (
    <nav
      aria-label="主导航"
      className="fixed bottom-0 left-0 right-0 z-30 bg-[var(--bg-paper)]/95 backdrop-blur-xs border-t border-[var(--border-rule)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="max-w-2xl mx-auto grid grid-cols-4">
        {navItems.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onChangeTab(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[56px] py-1.5 flex flex-col items-center justify-center gap-1 transition-colors ${
                isActive
                  ? 'text-[var(--accent-red)] font-semibold'
                  : 'text-[var(--text-muted)] active:text-[var(--text-ink)]'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-6 right-6 h-[2px] bg-[var(--accent-red)]" />
              )}
              <div className="relative">
                {item.renderIcon(isActive)}
                {item.badge && (
                  <span className="tabular-nums absolute -top-1.5 -right-3 px-1 min-w-[15px] h-[15px] text-[9.5px] leading-[15px] text-center font-bold bg-[var(--accent-red)] text-white">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[11px] tracking-wide">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
