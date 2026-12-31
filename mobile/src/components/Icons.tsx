/**
 * 统一线宽（1.65px）报刊级纯矢量 SVG 图标组件集模块。
 *
 * 全站禁用 Emoji 充当功能图标，所有图形均继承语义文本色并支持无障碍隐藏。
 */

interface IconProps {
  className?: string;
  filled?: boolean;
}

/**
 * 今日读报（折页报纸版面）图标。
 */
export function NewspaperIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M4 5h13a1 1 0 0 1 1 1v13a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5Z" />
      <path d="M18 9h2a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2" />
      <path d="M7.5 9h7M7.5 13h7M7.5 17h4.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 原始出处与多源合稿链接图标。
 */
export function SourceLinkIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1.5 1.5" strokeLinecap="round" />
      <path d="M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1.5-1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 向下快切下一篇图标（用于右侧竖栏长文秒跳）。
 */
export function ChevronDownIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} aria-hidden="true">
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 同步刷新最新期刊图标。
 */
export function RefreshIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
      <path d="M20 11a8 8 0 1 0 2 5.3" strokeLinecap="round" />
      <path d="M20 5v6h-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 本期信源分布透视（横向分布条形图）图标。
 */
export function SourceDistIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M4 5v14h16" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.5 9h10.5M7.5 13h7M7.5 17h4" strokeLinecap="round" strokeWidth="2.1" />
    </svg>
  );
}

/**
 * 往期报库与剪报归档（合订书架）图标。
 */
export function ArchiveShelfIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <rect x="4" y="4" width="16" height="5" />
      <path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" />
      <path d="M10 13h4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 应用与编务设置（精密推子调节）图标。
 */
export function SlidersIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0" strokeLinecap="round" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="17" r="2" />
    </svg>
  );
}

/**
 * 剪报书签收藏（支持空心未收藏与实心已收藏双态）图标。
 */
export function BookmarkIcon({ className = 'w-5 h-5', filled = false }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.65"
      className={className}
      aria-hidden="true"
    >
      <path d="M6 4h12v16l-6-4-6 4V4Z" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 复制单篇纯净 Markdown 图标。
 */
export function CopyMdIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <rect x="8" y="8" width="12" height="12" />
      <path d="M16 8V5H5v11h3" />
    </svg>
  );
}

/**
 * 跨期关联事件历史脉络时间线图标。
 */
export function TimelineIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <circle cx="6" cy="6" r="2" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="12" r="2" />
      <path d="M6 8v8M8 6.8l8 4.2M8 17.2l8-4.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 全局快速目录清单图标。
 */
export function TocListIcon({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M4 7h2M9 7h11M4 12h2M9 12h11M4 17h2M9 17h11" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 全屏放大查看图表与三线表图标。
 */
export function ExpandIcon({ className = 'w-3.5 h-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 检索放大镜图标。
 */
export function SearchIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.2 4.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * 拆封展信图标（用于信封封面底部拆封提示）。
 */
export function EnvelopeOpenIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} aria-hidden="true">
      <path d="M3 10.5 12 4l9 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19v-8.5Z" strokeLinejoin="round" />
      <path d="m3.5 10.8 8.5 5.4 8.5-5.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 返回/收起左箭头图标（用于展开精读信纸顶栏）。
 */
export function ArrowLeftIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path d="M15 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 回到顶部图标（顶横线加向上箭头，用于信封流回第 1 封及长文滚回顶部）。
 */
export function ArrowUpToTopIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" className={className} aria-hidden="true">
      <path d="M5 5h14" strokeLinecap="round" />
      <path d="M12 20V9M7.5 13.5 12 9l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
