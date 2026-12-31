"""三槽位解耦多厂商大模型路由器模块。

将初筛提纯（Extractor）、主编撰稿（Editor）与向量嵌入（Embedding）彻底解耦：
- Google 通道：采用官方当代 google-genai (>=3.8.0) Interactions API 与 embed_content。
- OpenAI 通道：兼容官方 GPT 系列及任意 OpenAI 协议接口，并自动挂载“反龙语雷霆腔”风格约束补丁。
- Anthropic 通道：支持 Claude 系列结构化 JSON 与长文成稿。
同时精确累加每次请求的真实 Input / Output / Thinking Token 耗量与折算费用，用于生成报尾出版铭牌。
"""

from __future__ import annotations

import asyncio
import json
import re
from typing import Any, Literal
from urllib.parse import urlparse

import httpx
from anthropic import AsyncAnthropic, DefaultAsyncHttpxClient
from google import genai
from google.genai import types as genai_types
from openai import AsyncOpenAI
from tenacity import retry, stop_after_attempt, wait_exponential

from ai_observer.config import AppSettings, RuntimeLLMSettings, SlotModelConfig
from ai_observer.models import EditionColophon

JSON_FENCE_RE = re.compile(r"```(?:json)?\s*([\s\S]*?)```", re.IGNORECASE)

OPENAI_ANTI_DRAGON_PATCH = """
【OpenAI 模型专项文风压制指令（最高优先级）】
1. 把复杂推演全部留在内部推理阶段，正文输出切换为《金融时报》/路透社平实白描电讯体。
2. 严禁使用破折号（——）制造戏剧化停顿或悬念；严禁单句成段故作深沉；严禁反问句与感叹号。
3. 严禁互联网黑话与造词隐喻（禁用：牌桌、护城河、深水区、降维打击、重锤、信号弹、分水岭、肌肉秀、范式转移、新纪元）。
4. 首句直陈主谓宾事实（何方、何时、发布或披露了何项具体动作与核心指标），不做任何铺垫。
""".strip()

DOMESTIC_API_DOMAINS = (
    ".cn", "deepseek.com", "aliyuncs.com", "moonshot.cn", "bigmodel.cn",
    "volces.com", "localhost", "127.0.0.1", "192.168.", "10.",
)

# 主流模型每百万 Token 标准单价参考表（USD / 1M Tokens: (input_price, output_including_thought_price)）
MODEL_PRICING_PER_1M: list[tuple[str, float, float]] = [
    ("gemini-4-carbon", 4.00, 20.00),
    ("gemini-4-neon", 3.00, 15.00),
    ("gemini-4-hydrogen", 1.50, 7.50),
    ("gemini-helium", 0.75, 3.75),
    ("gemini-3.8-flash", 0.75, 3.75),
    ("gemini-3.5-flash-lite", 0.30, 2.50),
    ("gemini-3.1-flash-lite", 0.10, 0.40),
    ("gpt-6", 2.50, 12.00),
    ("astra", 2.50, 12.00),
    ("o3", 2.00, 8.00),
    ("mini", 0.40, 1.60),
    ("claude-opus", 15.00, 75.00),
    ("claude-sonnet", 3.00, 15.00),
    ("claude-haiku", 0.80, 4.00),
]

USD_TO_JPY_RATE = 153.0


def estimate_call_usd(model_name: str, input_tokens: int, billed_output_tokens: int) -> float:
    """按模型标识匹配每百万 Token 参考单价，估算单次调用美元成本。"""
    lowered = model_name.lower()
    in_rate, out_rate = 1.50, 7.50
    for key, r_in, r_out in MODEL_PRICING_PER_1M:
        if key in lowered:
            in_rate, out_rate = r_in, r_out
            break
    return (input_tokens * in_rate + billed_output_tokens * out_rate) / 1_000_000.0


def extract_json_payload(raw_text: str) -> Any:
    """从大模型返回文本中稳健剥离可选代码块围栏并解析为 Python 对象。"""
    cleaned = raw_text.strip()
    fence = JSON_FENCE_RE.search(cleaned)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start_obj = cleaned.find("{")
        start_arr = cleaned.find("[")
        candidates = [i for i in (start_obj, start_arr) if i >= 0]
        if not candidates:
            raise
        start = min(candidates)
        end = max(cleaned.rfind("}"), cleaned.rfind("]"))
        if end <= start:
            raise
        return json.loads(cleaned[start : end + 1])


def _needs_proxy_for_url(base_url: str, proxy_url: str) -> bool:
    """判断给定大模型 API 地址是否需要经由配置的出站 HTTP/SOCKS 代理转发（国内常见域名与私有网段直接连接）。"""
    if not proxy_url:
        return False
    if not base_url:
        return True
    host = urlparse(base_url).netloc.lower()
    return not any(dom in host for dom in DOMESTIC_API_DOMAINS)


class LLMRouter:
    """统一封装 Google、OpenAI、Anthropic 三大通道、代理分流及真实 Token 账单计量的路由器。"""

    def __init__(self, settings: AppSettings, runtime: RuntimeLLMSettings) -> None:
        """注入全局凭据配置与运行时三槽位配置，并初始化单期 Token 与 Flex 半价命中累加器。"""
        self.settings = settings
        self.runtime = runtime
        self.llm_calls = 0
        self.flex_calls = 0
        self.tiered_routine_calls = 0
        self.input_tokens = 0
        self.output_tokens = 0
        self.thinking_tokens = 0
        self.total_tokens = 0
        self.cost_usd = 0.0
        self._flex_skip_budget: dict[str, int] = {}

    def _record_usage(
        self,
        model_name: str,
        in_tok: int,
        out_tok: int,
        thought_tok: int,
        total_tok: int,
        used_flex: bool = False,
    ) -> None:
        """累加单次模型调用的真实 Token 指标与费用（命中 Flex 弹性通道按官方 5 折计费）。"""
        self.llm_calls += 1
        if used_flex:
            self.flex_calls += 1
        self.input_tokens += max(0, in_tok)
        self.output_tokens += max(0, out_tok)
        self.thinking_tokens += max(0, thought_tok)
        effective_total = total_tok if total_tok > 0 else (in_tok + out_tok + thought_tok)
        self.total_tokens += max(0, effective_total)
        billed_out = out_tok + thought_tok
        multiplier = 0.5 if used_flex else 1.0
        self.cost_usd += estimate_call_usd(model_name, max(0, in_tok), max(0, billed_out)) * multiplier

    def resolve_tiered_editor_slot(self, is_lead_tier: bool, is_headline: bool) -> SlotModelConfig:
        """按稿件含金量分级调度主编模型：头版满血思考、重磅降思考保文笔、常规单源走轻量 Helium 吃满 Flex 半价。"""
        base = self.runtime.editor
        if is_headline:
            return base
        if base.provider == "google" and "gemini-4" in base.model.lower():
            if is_lead_tier:
                return base.model_copy(update={"thinking_level": "low"})
            self.tiered_routine_calls += 1
            return SlotModelConfig(
                provider="google", model="gemini-helium", thinking_level="low",
                base_url=base.base_url, api_key_override=base.api_key_override,
            )
        return base if is_lead_tier else base.model_copy(update={"thinking_level": "low"})

    def build_colophon(self, compile_duration_sec: float) -> EditionColophon:
        """汇总当期全部请求构建报尾出版铭牌（Colophon）对象，透明标注分级主编与 Flex 半价命中次数。"""
        ext = self.runtime.extractor
        ed = self.runtime.editor
        tier_tag = "+helium分级" if self.tiered_routine_calls > 0 else ""
        flex_tag = f" · Flex半价 {self.flex_calls}/{self.llm_calls}" if self.flex_calls > 0 else ""
        return EditionColophon(
            extractor_model=f"{ext.provider}/{ext.model} ({ext.thinking_level})",
            editor_model=f"{ed.provider}/{ed.model}{tier_tag} ({ed.thinking_level}{flex_tag})",
            llm_calls=self.llm_calls,
            input_tokens=self.input_tokens,
            output_tokens=self.output_tokens,
            thinking_tokens=self.thinking_tokens,
            total_tokens=self.total_tokens,
            estimated_cost_usd=round(self.cost_usd, 4),
            estimated_cost_jpy=round(self.cost_usd * USD_TO_JPY_RATE, 1),
            compile_duration_sec=round(compile_duration_sec, 1),
        )

    def _resolve_api_key(self, slot: SlotModelConfig) -> str:
        """按插槽覆盖优先、全局环境变量兜底的顺序解析对应厂商的 API Key。"""
        if slot.api_key_override.strip():
            return slot.api_key_override.strip()
        if slot.provider == "google":
            return self.settings.gemini_api_key.strip()
        if slot.provider == "openai":
            return self.settings.openai_api_key.strip()
        return self.settings.anthropic_api_key.strip()

    def _build_google_client(
        self, api_key: str, timeout_sec: float = 300.0
    ) -> tuple[genai.Client, httpx.Client]:
        """构建绑定显式 httpx 代理客户端与指定超时窗口的当代 Google GenAI 客户端。"""
        proxy = self.settings.outbound_proxy_url.strip() or None
        sync_http = httpx.Client(
            proxy=proxy,
            trust_env=False,
            timeout=httpx.Timeout(timeout_sec, connect=15.0),
        )
        http_opts = genai_types.HttpOptions(httpx_client=sync_http)
        return genai.Client(api_key=api_key, http_options=http_opts), sync_http

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=2, min=2, max=12), reraise=True)
    async def generate_structured_json(
        self,
        slot_name: Literal["extractor", "editor"],
        system_instruction: str,
        user_prompt: str,
        json_schema: dict[str, Any],
        slot_override: SlotModelConfig | None = None,
    ) -> dict[str, Any]:
        """调用指定槽位（初筛、主编或分级覆盖插槽）生成严格符合给定 JSON Schema 的结构化结果。"""
        slot = slot_override or (self.runtime.extractor if slot_name == "extractor" else self.runtime.editor)
        api_key = self._resolve_api_key(slot)
        if not api_key:
            raise RuntimeError(f"槽位 `{slot_name}` ({slot.provider}) 未配置有效的 API Key")

        effective_system = system_instruction
        if slot.provider == "openai" and slot_name == "editor":
            effective_system = f"{system_instruction}\n\n{OPENAI_ANTI_DRAGON_PATCH}"

        if slot.provider == "google":
            raw_text = await self._call_google_interaction(
                slot, api_key, effective_system, user_prompt, json_schema
            )
        elif slot.provider == "openai":
            raw_text = await self._call_openai_json(
                slot, api_key, effective_system, user_prompt, json_schema
            )
        else:
            raw_text = await self._call_anthropic_json(
                slot, api_key, effective_system, user_prompt, json_schema
            )

        parsed = extract_json_payload(raw_text)
        if not isinstance(parsed, dict):
            raise ValueError("模型返回根节点非 JSON 对象")
        return parsed

    async def _call_google_interaction(
        self,
        slot: SlotModelConfig,
        api_key: str,
        system_instruction: str,
        user_prompt: str,
        json_schema: dict[str, Any],
    ) -> str:
        """优先通过 Google Interactions Flex 半价通道调用，遇算力高峰 503 自动平滑回退标准通道。"""
        skip_count = self._flex_skip_budget.get(slot.model, 0)
        try_flex = skip_count <= 0
        if skip_count > 0:
            self._flex_skip_budget[slot.model] = skip_count - 1

        def _invoke_once(use_flex: bool) -> tuple[str, int, int, int, int]:
            """执行单次指定服务等级的同步 Interactions 请求并确保释放底层连接。"""
            timeout_s = 210.0 if use_flex else 360.0
            client, sync_http = self._build_google_client(api_key, timeout_sec=timeout_s)
            try:
                gen_cfg: dict[str, Any] = {}
                if slot.thinking_level:
                    gen_cfg["thinking_level"] = slot.thinking_level
                req_kwargs: dict[str, Any] = {
                    "model": slot.model,
                    "system_instruction": system_instruction,
                    "input": user_prompt,
                    "store": False,
                    "generation_config": gen_cfg or None,
                    "response_format": {
                        "type": "text",
                        "mime_type": "application/json",
                        "schema": json_schema,
                    },
                }
                if use_flex:
                    req_kwargs["service_tier"] = "flex"
                interaction = client.interactions.create(**req_kwargs)
                usage = getattr(interaction, "usage", None)
                in_t = int(getattr(usage, "total_input_tokens", 0) or 0)
                out_t = int(getattr(usage, "total_output_tokens", 0) or 0)
                th_t = int(getattr(usage, "total_thought_tokens", 0) or 0)
                tot_t = int(getattr(usage, "total_tokens", 0) or 0)
                return (interaction.output_text or "{}"), in_t, out_t, th_t, tot_t
            finally:
                client.close()
                sync_http.close()

        used_flex = False
        if try_flex:
            try:
                text, in_t, out_t, th_t, tot_t = await asyncio.to_thread(_invoke_once, True)
                self._flex_skip_budget[slot.model] = 0
                used_flex = True
            except Exception as exc:
                err_msg = str(exc).lower()
                if any(k in err_msg for k in ("400", "invalid_argument", "unsupported")):
                    self._flex_skip_budget[slot.model] = 9999
                elif isinstance(exc, httpx.TimeoutException) or any(
                    k in err_msg
                    for k in ("503", "service_unavailable", "high demand", "overloaded", "429", "timed out")
                ):
                    # 算力高峰期短暂跳过后 3 次同模型 Flex 排队，避免整刊并发批次逐一长时间等待
                    self._flex_skip_budget[slot.model] = 3
                else:
                    raise
                text, in_t, out_t, th_t, tot_t = await asyncio.to_thread(_invoke_once, False)
        else:
            text, in_t, out_t, th_t, tot_t = await asyncio.to_thread(_invoke_once, False)

        self._record_usage(slot.model, in_t, out_t, th_t, tot_t, used_flex=used_flex)
        return text

    async def _call_openai_json(
        self,
        slot: SlotModelConfig,
        api_key: str,
        system_instruction: str,
        user_prompt: str,
        json_schema: dict[str, Any],
    ) -> str:
        """通过 OpenAI 或兼容接口发起带推理强度控制与 JSON 输出约束的调用并采集 Token。"""
        base_url = (slot.base_url.strip() or self.settings.openai_base_url).rstrip("/")
        proxy = (
            self.settings.outbound_proxy_url.strip()
            if _needs_proxy_for_url(base_url, self.settings.outbound_proxy_url)
            else None
        )
        async with httpx.AsyncClient(proxy=proxy, trust_env=False, timeout=240.0) as http_client:
            client = AsyncOpenAI(api_key=api_key, base_url=base_url, http_client=http_client)
            schema_prompt = (
                f"{system_instruction}\n\n请严格输出符合以下 JSON Schema 的纯 JSON 对象：\n"
                f"{json.dumps(json_schema, ensure_ascii=False)}"
            )
            kwargs: dict[str, Any] = {
                "model": slot.model,
                "messages": [
                    {"role": "system", "content": schema_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "response_format": {"type": "json_object"},
            }
            if slot.thinking_level in {"low", "medium", "high"} and any(
                k in slot.model.lower() for k in ("o1", "o3", "o4", "gpt-5", "gpt-6", "astra", "sol")
            ):
                kwargs["reasoning_effort"] = slot.thinking_level
            resp = await client.chat.completions.create(**kwargs)
            usage = resp.usage
            if usage is not None:
                in_t = int(usage.prompt_tokens or 0)
                comp_t = int(usage.completion_tokens or 0)
                details = getattr(usage, "completion_tokens_details", None)
                th_t = int(getattr(details, "reasoning_tokens", 0) or 0)
                vis_out = max(0, comp_t - th_t)
                self._record_usage(slot.model, in_t, vis_out, th_t, int(usage.total_tokens or 0))
            return resp.choices[0].message.content or "{}"

    async def _call_anthropic_json(
        self,
        slot: SlotModelConfig,
        api_key: str,
        system_instruction: str,
        user_prompt: str,
        json_schema: dict[str, Any],
    ) -> str:
        """通过 Anthropic Claude Messages API 发起结构化 JSON 成稿请求并采集 Token。"""
        base_url = (slot.base_url.strip() or self.settings.anthropic_base_url).rstrip("/")
        proxy = self.settings.outbound_proxy_url.strip() if _needs_proxy_for_url(base_url, self.settings.outbound_proxy_url) else None
        async with DefaultAsyncHttpxClient(proxy=proxy, trust_env=False, timeout=240.0) as http_client:
            client = AsyncAnthropic(api_key=api_key, base_url=base_url, http_client=http_client)
            full_prompt = (
                f"{user_prompt}\n\n请仅输出严格符合以下 JSON Schema 的 JSON 对象，勿包含任何前后缀说明：\n"
                f"{json.dumps(json_schema, ensure_ascii=False)}"
            )
            resp = await client.messages.create(
                model=slot.model,
                max_tokens=16384,
                system=system_instruction,
                messages=[{"role": "user", "content": full_prompt}],
            )
            usage = getattr(resp, "usage", None)
            if usage is not None:
                in_t = int(getattr(usage, "input_tokens", 0) or 0)
                out_t = int(getattr(usage, "output_tokens", 0) or 0)
                self._record_usage(slot.model, in_t, out_t, 0, in_t + out_t)
            chunks = [blk.text for blk in resp.content if getattr(blk, "type", "") == "text"]
            return "\n".join(chunks) or "{}"

    async def embed_texts(self, texts: list[str]) -> tuple[str, list[list[float]]]:
        """调用配置的云端 Embedding 模型批量生成向量；未配置或失败时优雅退回空向量。"""
        provider = self.runtime.embedding_provider
        model_name = self.runtime.embedding_model.strip()
        if provider == "none" or not model_name or not texts:
            return "", []

        try:
            if provider == "google" and self.settings.gemini_api_key.strip():
                return await self._embed_google(model_name, texts)
            if provider == "openai" and self.settings.openai_api_key.strip():
                return await self._embed_openai(model_name, texts)
        except Exception:
            return "", []
        return "", []

    async def _embed_google(self, model_name: str, texts: list[str]) -> tuple[str, list[list[float]]]:
        """分批调用 Google GenAI embed_content 生成文本嵌入向量并确保连接释放。"""

        def _sync_embed() -> list[list[float]]:
            """在工作线程内按每批 50 条调用 Google 文本嵌入接口。"""
            client, sync_http = self._build_google_client(self.settings.gemini_api_key.strip())
            vectors: list[list[float]] = []
            try:
                for idx in range(0, len(texts), 50):
                    batch = [t[:2000] for t in texts[idx : idx + 50]]
                    res = client.models.embed_content(
                        model=model_name,
                        contents=batch,
                        config=genai_types.EmbedContentConfig(output_dimensionality=256),
                    )
                    for emb in res.embeddings or []:
                        vectors.append(list(emb.values or []))
                return vectors
            finally:
                client.close()
                sync_http.close()

        vecs = await asyncio.to_thread(_sync_embed)
        return f"google:{model_name}", vecs

    async def _embed_openai(self, model_name: str, texts: list[str]) -> tuple[str, list[list[float]]]:
        """分批调用 OpenAI Embeddings 接口生成向量。"""
        base_url = self.settings.openai_base_url.rstrip("/")
        proxy = (
            self.settings.outbound_proxy_url.strip()
            if _needs_proxy_for_url(base_url, self.settings.outbound_proxy_url)
            else None
        )
        vectors: list[list[float]] = []
        async with httpx.AsyncClient(proxy=proxy, trust_env=False, timeout=90.0) as http_client:
            client = AsyncOpenAI(
                api_key=self.settings.openai_api_key.strip(),
                base_url=base_url,
                http_client=http_client,
            )
            for idx in range(0, len(texts), 64):
                batch = [t[:2000] for t in texts[idx : idx + 64]]
                res = await client.embeddings.create(model=model_name, input=batch)
                for item in res.data:
                    vectors.append(list(item.embedding))
        return f"openai:{model_name}", vectors
