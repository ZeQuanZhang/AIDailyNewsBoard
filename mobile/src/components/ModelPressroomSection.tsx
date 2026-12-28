/**
 * 三槽位大模型热切换与手动加印编务子工作台组件（嵌入于 Tab 4「设置」内）。
 *
 * 承载最近一期真实 Token 耗量铭牌、Google / OpenAI / Anthropic 模型路由配置及即时早晚报加印触发器。
 */

import { useEffect, useState } from 'react';
import type {
  ConnectionSettings,
  EditionType,
  JobStatus,
  LLMProvider,
  NewspaperEdition,
  RuntimeLLMSettings,
  SlotModelConfig,
} from '../types';
import {
  fetchJobStatus,
  fetchLLMSettings,
  saveLLMSettings,
  triggerImmediatePublish,
} from '../services/api';

interface ModelPressroomProps {
  conn: ConnectionSettings;
  currentEdition: NewspaperEdition | null;
  onPublishedNewEdition: (editionId: string) => void;
}

const PRESET_MODELS: Record<LLMProvider, string[]> = {
  google: ['gemini-4-neon', 'gemini-4-carbon', 'gemini-helium', 'gemini-3.5-flash-lite'],
  openai: ['gpt-6.2-astra', 'gpt-6.2-sol', 'o3', 'gpt-4.1-mini'],
  anthropic: ['claude-sonnet-4-5', 'claude-opus-4-5', 'claude-haiku-3-5'],
};

/**
 * 渲染模型热切换面板、当期 Token 耗量铭牌与即时编发控制台。
 */
export function ModelPressroomSection({
  conn,
  currentEdition,
  onPublishedNewEdition,
}: ModelPressroomProps) {
  const [llm, setLlm] = useState<RuntimeLLMSettings | null>(null);
  const [envKeys, setEnvKeys] = useState<Record<string, boolean>>({});
  const [llmMsg, setLlmMsg] = useState('');
  const [job, setJob] = useState<JobStatus | null>(null);

  useEffect(() => {
    if (!conn.serverUrl || !conn.apiToken) return;
    let cancelled = false;
    /**
     * 拉取服务端模型路由与当前任务状态。
     */
    async function loadPressroom() {
      try {
        const [llmRes, jobRes] = await Promise.all([
          fetchLLMSettings(conn),
          fetchJobStatus(conn),
        ]);
        if (!cancelled) {
          setLlm(llmRes.runtime);
          setEnvKeys(llmRes.env_keys_configured);
          setJob(jobRes);
        }
      } catch (err) {
        if (!cancelled) {
          setLlmMsg(err instanceof Error ? err.message : '读取服务端模型配置失败');
        }
      }
    }
    void loadPressroom();
    return () => {
      cancelled = true;
    };
  }, [conn.serverUrl, conn.apiToken]);

  useEffect(() => {
    if (!job?.running) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchJobStatus(conn);
        setJob(next);
        if (!next.running && next.stage === 'completed' && next.last_edition_id) {
          onPublishedNewEdition(next.last_edition_id);
        }
      } catch {
        // 忽略偶发轮询抖动
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [job?.running, conn, onPublishedNewEdition]);

  /**
   * 局部更新初筛或主编槽位字段。
   */
  function patchSlot(slotKey: 'extractor' | 'editor', patch: Partial<SlotModelConfig>) {
    if (!llm) return;
    setLlm({ ...llm, [slotKey]: { ...llm[slotKey], ...patch } });
  }

  /**
   * 提交保存热切换后的三槽位大模型配置。
   */
  async function handleSaveLLM(e: React.FormEvent) {
    e.preventDefault();
    if (!llm) return;
    setLlmMsg('正在热更新服务端模型路由...');
    try {
      const saved = await saveLLMSettings(conn, llm);
      setLlm(saved);
      setLlmMsg('模型切换已生效（OpenAI 通道已自动启用反龙语白描压制）');
    } catch (err) {
      setLlmMsg(err instanceof Error ? err.message : '保存模型配置失败');
    }
  }

  /**
   * 手动触发立即编发一期早报或晚报。
   */
  async function handleTriggerEdition(editionType: EditionType) {
    try {
      await triggerImmediatePublish(conn, editionType, true);
      const status = await fetchJobStatus(conn);
      setJob(status);
    } catch (err) {
      setLlmMsg(err instanceof Error ? err.message : '启动加印失败');
    }
  }

  const col = currentEdition?.colophon;

  return (
    <div className="space-y-6">
      {currentEdition && (
        <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-1.5 tabular-nums">
          <div className="font-bold text-[var(--accent-red)]">
            最近一期（《{currentEdition.title}》{currentEdition.issue_date}）耗量统计
          </div>
          {col && col.total_tokens > 0 ? (
            <div className="text-[var(--text-secondary)] space-y-0.5 leading-relaxed">
              <div>
                主笔：{col.editor_model} · 初筛：{col.extractor_model}
              </div>
              <div>
                调用 {col.llm_calls} 次 · Input {col.input_tokens.toLocaleString()} / Output{' '}
                {col.output_tokens.toLocaleString()} / Thinking{' '}
                {col.thinking_tokens.toLocaleString()} Tokens
              </div>
              <div>
                总计 {col.total_tokens.toLocaleString()} Tokens（约{' '}
                {col.estimated_cost_usd.toFixed(3)} 美元 / ¥{col.estimated_cost_jpy.toFixed(0)}{' '}
                日元） · 编译耗时 {col.compile_duration_sec}s
              </div>
            </div>
          ) : (
            <div className="text-[var(--text-muted)]">
              本期出刊于铭牌升级前，自下一期编发后在此自动呈现精确到个位的官方 Usage Token 账单。
            </div>
          )}
        </div>
      )}

      {llm ? (
        <form onSubmit={handleSaveLLM} className="space-y-4">
          <div className="text-[var(--text-muted)]">
            服务端环境变量密钥就绪态：Google({envKeys.google ? '已就绪' : '未配'}) · OpenAI(
            {envKeys.openai ? '已就绪' : '未配'}) · Anthropic(
            {envKeys.anthropic ? '已就绪' : '未配'})
          </div>

          {(['editor', 'extractor'] as const).map((slotKey) => {
            const slot = llm[slotKey];
            const title =
              slotKey === 'editor'
                ? '主编深度撰稿槽（决定成报文风与核验深度）'
                : '初筛结构化提纯槽（高频低成本读原文）';
            return (
              <div
                key={slotKey}
                className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-2.5"
              >
                <div className="font-bold text-[var(--accent-red)]">{title}</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[var(--text-muted)] mb-1">厂商通道</label>
                    <select
                      value={slot.provider}
                      onChange={(e) => {
                        const p = e.target.value as LLMProvider;
                        patchSlot(slotKey, { provider: p, model: PRESET_MODELS[p][0] });
                      }}
                      className="w-full min-h-[38px] border border-[var(--border-rule)] px-2 bg-[var(--bg-paper)]"
                    >
                      <option value="google">Google Gemini</option>
                      <option value="openai">OpenAI / GPT（内置反龙语）</option>
                      <option value="anthropic">Anthropic Claude</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[var(--text-muted)] mb-1">
                      思考强度 (Thinking)
                    </label>
                    <select
                      value={slot.thinking_level}
                      onChange={(e) => patchSlot(slotKey, { thinking_level: e.target.value })}
                      className="w-full min-h-[38px] border border-[var(--border-rule)] px-2 bg-[var(--bg-paper)]"
                    >
                      <option value="minimal">minimal</option>
                      <option value="low">low</option>
                      <option value="medium">medium</option>
                      <option value="high">high</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[var(--text-muted)] mb-1">模型标识符</label>
                  <input
                    type="text"
                    value={slot.model}
                    onChange={(e) => patchSlot(slotKey, { model: presetOrText(e.target.value) })}
                    className="w-full min-h-[38px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-2.5"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {PRESET_MODELS[slot.provider].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => patchSlot(slotKey, { model: preset })}
                        className="px-2 py-1 bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {slot.provider !== 'google' && (
                  <input
                    type="url"
                    value={slot.base_url}
                    onChange={(e) => patchSlot(slotKey, { base_url: e.target.value })}
                    placeholder="可选自定义 Base URL（留空使用官方默认）"
                    className="w-full min-h-[38px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-2.5"
                  />
                )}
                <input
                  type="password"
                  value={slot.api_key_override}
                  onChange={(e) => patchSlot(slotKey, { api_key_override: e.target.value })}
                  placeholder="可选独立 API Key（留空则复用服务器 .env 密钥）"
                  className="w-full min-h-[38px] bg-[var(--bg-paper)] border border-[var(--border-rule)] px-2.5"
                />
              </div>
            );
          })}

          {llmMsg && (
            <div className="px-3 py-2 bg-[var(--bg-elevated)] border-l-2 border-[var(--accent-red)]">
              {llmMsg}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[40px] bg-[var(--accent-red)] text-white px-4 font-semibold"
            >
              保存模型热切换
            </button>
          </div>
        </form>
      ) : (
        <div className="py-6 text-center text-[var(--text-muted)]">
          请先在「阅读与连接」页配置有效的服务器地址与访问密钥。
        </div>
      )}

      <div className="p-3.5 bg-[var(--bg-elevated)] border border-[var(--border-rule)] space-y-3">
        <div className="font-bold text-[var(--text-ink)]">定时排期与手动加印控制台</div>
        <p className="text-[var(--text-secondary)] leading-relaxed">
          自动排期：周一至周五 <strong>08:00《早报》</strong>（周一自动合并 62h 跨周末全量）、
          <strong>18:00《晚报》</strong>。
        </p>
        {job && (
          <div className="p-2.5 bg-[var(--bg-paper)] border border-[var(--border-hairline)]">
            任务状态：
            <strong className="text-[var(--accent-red)] ml-1">
              {job.running ? `编撰中 — ${job.stage}` : job.stage}
            </strong>
            {job.last_error && (
              <div className="text-[var(--accent-red)] mt-1">错误：{job.last_error}</div>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={Boolean(job?.running)}
            onClick={() => handleTriggerEdition('morning')}
            className="min-h-[42px] bg-[var(--text-ink)] text-[var(--bg-paper)] font-semibold disabled:opacity-50"
          >
            立即加印早报
          </button>
          <button
            type="button"
            disabled={Boolean(job?.running)}
            onClick={() => handleTriggerEdition('evening')}
            className="min-h-[42px] border border-[var(--text-ink)] text-[var(--text-ink)] font-semibold disabled:opacity-50"
          >
            立即加印晚报
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 规整用户手动输入的模型标识字符串。
 */
function presetOrText(raw: string): string {
  return raw;
}
