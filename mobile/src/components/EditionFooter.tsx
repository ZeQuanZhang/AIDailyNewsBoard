/**
 * 报尾出版铭牌（Edition Colophon）与透明防漏过滤审计页脚组件模块。
 *
 * 在外层导读卡片流末尾呈现本期采编漏斗、精确到个位的官方 Usage Token 账单及被剔除软文/旧闻审计单。
 */

import { useState } from 'react';
import { Browser } from '@capacitor/browser';
import type { NewspaperEdition } from '../types';

interface EditionColophonFooterProps {
  edition: NewspaperEdition;
}

/**
 * 渲染报尾出版铭牌（Colophon）及被剔除条目的透明防漏审计折叠单。
 */
export function EditionColophonFooter({ edition }: EditionColophonFooterProps) {
  const [showFilteredAudit, setShowFilteredAudit] = useState(false);
  const col = edition.colophon;

  return (
    <footer className="mt-8 pt-4 border-t-2 border-[var(--border-rule)] space-y-4 text-xs text-[var(--text-muted)]">
      <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-1.5">
        <div className="text-[11px] font-bold tracking-wider text-[var(--accent-red)]">
          出版铭牌 · EDITION COLOPHON · 《{edition.title}》
        </div>
        <div className="tabular-nums leading-relaxed text-[var(--text-secondary)]">
          <div>
            采编漏斗：候选原文 {edition.total_raw_count} 篇 → 正式成稿 {edition.story_count}{' '}
            篇（A4 印刷版共 {edition.page_count} 页）
          </div>
          {col && col.total_tokens > 0 ? (
            <>
              <div>
                模型配置：主笔 {col.editor_model} · 初筛 {col.extractor_model}
              </div>
              <div>
                实测耗量：请求 {col.llm_calls} 次 · Input {col.input_tokens.toLocaleString()} /
                Output {col.output_tokens.toLocaleString()} / Thinking{' '}
                {col.thinking_tokens.toLocaleString()} （合计 {col.total_tokens.toLocaleString()}{' '}
                Tokens）
              </div>
              <div>
                折算成本：约 {col.estimated_cost_usd.toFixed(3)} 美元（约 ¥
                {col.estimated_cost_jpy.toFixed(0)} 日元） · 编译耗时 {col.compile_duration_sec}s
              </div>
            </>
          ) : (
            <div>
              本期为铭牌计量升级前生成的存档期刊，新编发期刊自动记录精确到个位的官方 Token 账单。
            </div>
          )}
        </div>
      </div>

      {edition.filtered_items.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowFilteredAudit((v) => !v)}
            className="w-full min-h-[44px] px-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-between"
          >
            <span className="tabular-nums text-[var(--text-secondary)]">
              本期已剔除非核心或跨期重复条目（{edition.filtered_items.length} 条 · 点击审计）
            </span>
            <span className="text-[var(--accent-red)] font-semibold">
              {showFilteredAudit ? '收起' : '展开'}
            </span>
          </button>

          {showFilteredAudit && (
            <ul className="mt-2 p-3 bg-[var(--bg-elevated)] border border-[var(--border-hairline)] space-y-2.5">
              {edition.filtered_items.map((item, idx) => (
                <li
                  key={`${item.url}-${idx}`}
                  className="pb-2 border-b border-[var(--border-hairline)] last:border-b-0 flex flex-col gap-0.5"
                >
                  <button
                    type="button"
                    onClick={() => Browser.open({ url: item.url })}
                    className="text-left font-medium text-[var(--text-ink)] active:text-[var(--accent-red)]"
                  >
                    [{item.source_name}] {item.title}
                  </button>
                  <span className="text-[11px]">剔除原因：{item.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </footer>
  );
}
