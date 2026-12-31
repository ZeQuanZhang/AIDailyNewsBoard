"""《AI观察》早晚报全链路主编编撰引擎。

按四阶段驱动整期报纸生成：
1. 初筛提纯：分批调用轻量模型提取事实卡片，剔除纯软文与无实质动作的预热稿。
2. 跨期对齐：融合双语特征指纹与向量聚类，拦截往期纯搬运旧闻，精准标注「续报」与「补报」。
3. 分维度深度成稿：按早报/晚报镜像阅读动线拆分批次（每批最多 5 个事件簇）调用主编模型，
   杜绝单次长输出后半段偷懒，确保每条新闻独立深度详写并提取可对比硬数据图表规格。
4. 终审排版：逐篇通过反套话/反龙语文风质检，生成确定性矢量 SVG/三线表并独立子进程编译 A4 PDF。
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from ai_observer.charts import render_visual_html
from ai_observer.config import AppSettings
from ai_observer.dedup import cluster_and_reconcile_events
from ai_observer.llm_router import LLMRouter
from ai_observer.models import (
    DIMENSION_LABELS,
    ChartSeries,
    ChartSpec,
    CompiledStory,
    DimensionKey,
    EditionType,
    EventCluster,
    FactCard,
    FilteredItemAudit,
    NewspaperEdition,
    RawArticle,
    SourceRef,
    get_dimension_order,
)
from ai_observer.pdf_renderer import render_edition_pdf_subprocess
from ai_observer.storage import ObserverStore
from ai_observer.style_guard import enforce_story_style

WEEKDAY_CN = ("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")

EXTRACTOR_SYSTEM_PROMPT = """
你是《AI观察》情报初筛编辑。请逐篇审读输入的原始资讯，输出结构化事实卡片：
1. 仅当文章属于纯商业卖课软文、无具体内容的会议预热、或与 AI/算力芯片/机器人完全无关时，将 is_valid_ai_news 设为 false 并写明简短原因。
2. 凡有实质动作（新模型/权重、技术报告、推理框架适配、芯片封装算力、Agent工具、企业AI财报营收、投融资、监管政策、安全事件）一律设为 true，严禁因篇幅小而漏放。
3. region: 主体为中国公司/机构/政策填 "cn"，海外主体填 "global"。
4. track: 模型架构、开源代码、算力工程、硬件芯片、产品功能与科研评测填 "tech"；财报营收、股价波动、投融资并购、商业化运营数据与政府监管政策填 "biz"。
5. hard_metrics: 原样提取文中出现的具体参数、价格、跑分、融资金额、卡数、吞吐量等硬数字。
""".strip()

EXTRACTOR_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "article_id": {"type": "string"},
                    "is_valid_ai_news": {"type": "boolean"},
                    "reject_reason": {"type": "string"},
                    "event_core": {"type": "string"},
                    "entities": {"type": "array", "items": {"type": "string"}},
                    "region": {"type": "string", "enum": ["cn", "global"]},
                    "track": {"type": "string", "enum": ["tech", "biz"]},
                    "occurred_time_note": {"type": "string"},
                    "hard_metrics": {"type": "array", "items": {"type": "string"}},
                    "significance_score": {"type": "integer"},
                },
                "required": [
                    "article_id",
                    "is_valid_ai_news",
                    "event_core",
                    "entities",
                    "region",
                    "track",
                    "hard_metrics",
                    "significance_score",
                ],
            },
        }
    },
    "required": ["items"],
}

EDITOR_SYSTEM_PROMPT = """
你是中文深度商业科技报刊《AI观察》的主编。请将输入的每一个事件簇编译为正式报纸深度报道，严格遵守以下铁律：
1. 【全员深度展开，严禁简讯压缩】输入的每一个 cluster_id 都必须产出一篇完整独立的正式报道（严禁漏掉任何一个簇，严禁两三句话带过）。普通报道写 2~3 个充实自然段（350~650 字），头版重磅（headline）深度展开 3~4 个自然段（600~950 字），把事件背景、具体动作、关键架构参数或财务数据、适用条件与来龙去脉全部交代透彻；若事件簇汇总了同一开源仓库的多条滚动 Release 提交，请按「核心新特性 + 关键修复」合写为一篇精炼工程汇总。
2. 【信封导语 brief】为每篇报道另写一段 50~85 字的 brief 精炼导语，直给核心动作与最硬的 1~2 个关键数字或影响，供读者扫一眼即决定是否拆封精读，严禁空洞钩子与 AI 套话。
3. 【多源合稿与时间口径】综合同一事件簇内官方一手源与媒体报道的全部独有细节；在正文中自然区分事件发生时间、官方公告时间与媒体报道时间。dateline 格式示例：「12月27日 · 正式开放权重」或「12月27日 · 财报与市场行情」（若该簇标有 followup_tag 为“续报”，请聚焦前情之外的新增事实与本土实测）。
4. 【老练克制文风红线】知名公司直切新闻事实；彻底摒弃段尾法务免责补丁；严禁先否定后纠正句式、严禁“值得关注的是”“未来仍需观察”等 AI 套话、严禁破折号戏剧化悬念与感叹号/反问句，不做主观预测。
5. 【克制配图与三线表规则】仅当报道包含 3 组及以上可横向对比的真实硬数据或清晰多节点时间线时，才在 chart 字段填写结构化数据（kind 可选 "bar"、"table"、"timeline"）；不足 3 组硬数据时 chart.kind 必须填 "none"，严禁估算或编造数字。
""".strip()

EDITOR_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "stories": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "cluster_id": {"type": "string"},
                    "dateline": {"type": "string"},
                    "headline": {"type": "string"},
                    "brief": {"type": "string"},
                    "paragraphs": {"type": "array", "items": {"type": "string"}},
                    "chart": {
                        "type": "object",
                        "properties": {
                            "kind": {"type": "string", "enum": ["none", "bar", "table", "timeline"]},
                            "title": {"type": "string"},
                            "subtitle": {"type": "string"},
                            "unit": {"type": "string"},
                            "categories": {"type": "array", "items": {"type": "string"}},
                            "values": {"type": "array", "items": {"type": "number"}},
                            "highlight_index": {"type": "integer"},
                            "headers": {"type": "array", "items": {"type": "string"}},
                            "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                            "timeline_nodes": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {"time": {"type": "string"}, "event": {"type": "string"}},
                                    "required": ["time", "event"],
                                },
                            },
                            "source_note": {"type": "string"},
                        },
                        "required": ["kind"],
                    },
                },
                "required": ["cluster_id", "dateline", "headline", "brief", "paragraphs", "chart"],
            },
        }
    },
    "required": ["stories"],
}


def compute_edition_window(
    edition_type: EditionType, anchor_time: datetime | None = None, tz_name: str = "Asia/Shanghai"
) -> tuple[datetime, datetime, str, str]:
    """按北京时间排期规则计算早报（含周一 62 小时跨周末合刊）或晚报的精确覆盖窗口。"""
    tz = ZoneInfo(tz_name)
    now_local = (anchor_time or datetime.now(tz)).astimezone(tz)
    issue_date = now_local.strftime("%Y-%m-%d")

    if edition_type == "morning":
        end_dt = now_local.replace(hour=8, minute=0, second=0, microsecond=0)
        if now_local.hour < 6:
            end_dt = now_local
        # 周一（weekday == 0）自动合并上周五 18:00 至周一 08:00 全量跨周末情报
        if end_dt.weekday() == 0:
            start_dt = (end_dt - timedelta(days=3)).replace(hour=18, minute=0, second=0, microsecond=0)
            label = (
                f"北京时间 {start_dt.month}月{start_dt.day}日（周五）18:00 — "
                f"{end_dt.month}月{end_dt.day}日（周一）08:00 · 跨周末合刊"
            )
        else:
            start_dt = (end_dt - timedelta(days=1)).replace(hour=18, minute=0, second=0, microsecond=0)
            label = f"北京时间 {start_dt.month}月{start_dt.day}日 18:00 — {end_dt.month}月{end_dt.day}日 08:00"
    else:
        end_dt = now_local.replace(hour=18, minute=0, second=0, microsecond=0)
        if now_local.hour < 16:
            end_dt = now_local
        start_dt = end_dt.replace(hour=8, minute=0, second=0, microsecond=0)
        label = f"北京时间 {end_dt.month}月{end_dt.day}日 08:00 — 18:00"

    return start_dt, end_dt, issue_date, label


class EditorialPipeline:
    """串联采集库、多模型路由、跨期去重与印刷级 PDF 编译的主编流水线。"""

    def __init__(self, settings: AppSettings, store: ObserverStore) -> None:
        """注入全局配置与持久化存储实例。"""
        self.settings = settings
        self.store = store

    async def _extract_fact_cards(
        self, router: LLMRouter, articles: list[RawArticle], tz: ZoneInfo
    ) -> dict[str, FactCard]:
        """以每批 8 篇并发调用轻量初筛槽位，将原始全文提纯为结构化事实卡片。"""
        cards: dict[str, FactCard] = {}
        sem = asyncio.Semaphore(3)

        async def _run_batch(batch: list[RawArticle]) -> None:
            """单批次初筛请求执行器。"""
            async with sem:
                blocks: list[str] = []
                for art in batch:
                    pub_str = art.published_at.astimezone(tz).strftime("%Y-%m-%d %H:%M")
                    links_str = ", ".join(art.outbound_links[:4])
                    blocks.append(
                        f"[article_id={art.id}] 信源={art.source_name} | 预设地域={art.region} | "
                        f"发布时间={pub_str}\n标题：{art.title}\n关联一手外链：{links_str}\n"
                        f"正文节选：\n{art.content[:2200]}"
                    )
                prompt = "请审读以下原始资讯批次并输出 JSON 事实卡片列表：\n\n" + "\n\n---\n\n".join(blocks)
                data = await router.generate_structured_json(
                    slot_name="extractor",
                    system_instruction=EXTRACTOR_SYSTEM_PROMPT,
                    user_prompt=prompt,
                    json_schema=EXTRACTOR_JSON_SCHEMA,
                )
                for raw_item in data.get("items", []):
                    try:
                        card = FactCard.model_validate(raw_item)
                        cards[card.article_id] = card
                    except Exception:
                        continue

        batches = [articles[i : i + 8] for i in range(0, len(articles), 8)]
        await asyncio.gather(*[_run_batch(b) for b in batches])
        return cards

    async def _write_cluster_chunk(
        self,
        router: LLMRouter,
        dimension: DimensionKey,
        clusters: list[EventCluster],
        tz: ZoneInfo,
    ) -> list[CompiledStory]:
        """针对同一维度下的最多 5 个事件簇调用旗舰主编槽位进行深度合稿撰文。"""
        dim_cn, dim_en = DIMENSION_LABELS[dimension]
        cluster_prompts: list[str] = []
        cluster_map = {c.cluster_id: c for c in clusters}

        for cl in clusters:
            src_blocks: list[str] = []
            for idx, art in enumerate(cl.articles[:5], start=1):
                pub_local = art.published_at.astimezone(tz).strftime("%m月%d日 %H:%M")
                refs = " ; ".join(art.outbound_links[:4])
                src_blocks.append(
                    f"  [来源{idx}] {art.source_name}（{pub_local}）《{art.title}》\n"
                    f"  原链接：{art.url} | 文内一手链接：{refs or '无'}\n"
                    f"  正文：\n{art.content[:3200]}"
                )
            tag_hint = f"【特殊状态：{cl.followup_tag}】{cl.prior_summary}" if cl.followup_tag else "【状态：本期新事件】"
            cluster_prompts.append(
                f"=== 事件簇 cluster_id={cl.cluster_id} | 所属版面：{dim_cn} ({dim_en}) ===\n"
                f"{tag_hint}\n"
                f"初筛提炼要点：{'; '.join(cl.merged_facts[:8])}\n"
                + "\n".join(src_blocks)
            )

        user_prompt = (
            f"当前编撰维度：【{dim_cn}】。\n"
            f"共有 {len(clusters)} 个独立事件簇，请逐一深度成稿（严禁遗漏任何一个 cluster_id）：\n\n"
            + "\n\n====================\n\n".join(cluster_prompts)
        )

        is_headline = dimension == "headline"
        is_lead = is_headline or any(c.significance_score >= 8 or len(c.articles) >= 2 for c in clusters)
        active_slot = router.resolve_tiered_editor_slot(is_lead_tier=is_lead, is_headline=is_headline)
        res = await router.generate_structured_json(
            slot_name="editor", system_instruction=EDITOR_SYSTEM_PROMPT,
            user_prompt=user_prompt, json_schema=EDITOR_JSON_SCHEMA, slot_override=active_slot,
        )

        compiled: list[CompiledStory] = []
        for item in res.get("stories", []):
            cid = str(item.get("cluster_id", "")).strip()
            cl = cluster_map.get(cid)
            if cl is None:
                continue
            raw_chart = item.get("chart") or {"kind": "none"}
            try:
                chart_spec = ChartSpec(
                    kind=raw_chart.get("kind", "none"),
                    title=str(raw_chart.get("title", "")),
                    subtitle=str(raw_chart.get("subtitle", "")),
                    unit=str(raw_chart.get("unit", "")),
                    categories=[str(x) for x in raw_chart.get("categories", [])],
                    values=[float(x) for x in raw_chart.get("values", [])],
                    highlight_index=int(raw_chart.get("highlight_index", -1)),
                    series=[ChartSeries.model_validate(s) for s in raw_chart.get("series", [])],
                    headers=[str(x) for x in raw_chart.get("headers", [])],
                    rows=[[str(cell) for cell in r] for r in raw_chart.get("rows", [])],
                    timeline_nodes=raw_chart.get("timeline_nodes", []),
                    source_note=str(raw_chart.get("source_note", "")),
                )
            except Exception:
                chart_spec = ChartSpec(kind="none")

            dateline = str(item.get("dateline", "")).strip()
            if cl.followup_tag and cl.followup_tag not in dateline:
                dateline = f"{dateline} · {cl.followup_tag}" if dateline else cl.followup_tag

            source_refs = [
                SourceRef(
                    source_name=a.source_name,
                    title=a.title,
                    url=a.url,
                    published_at=a.published_at.astimezone(tz).strftime("%m-%d %H:%M"),
                )
                for a in cl.articles
            ]

            story = CompiledStory(
                id=cid,
                dimension=dimension,
                followup_tag=cl.followup_tag,
                dateline=dateline,
                headline=str(item.get("headline", "")).strip(),
                brief=str(item.get("brief", "")).strip(),
                significance_score=cl.significance_score,
                paragraphs=[str(p).strip() for p in item.get("paragraphs", []) if str(p).strip()],
                entities=list(cl.primary_entities),
                chart=chart_spec if chart_spec.kind != "none" else None,
                visual_html="",
                sources=source_refs,
            )
            story = await enforce_story_style(story, router=router)
            if story.chart is not None:
                story.visual_html = render_visual_html(story.chart)
            compiled.append(story)

        return compiled

    async def build_edition(
        self,
        edition_type: EditionType,
        anchor_time: datetime | None = None,
        pre_filtered_audit: list[FilteredItemAudit] | None = None,
    ) -> NewspaperEdition:
        """执行从时间窗取数、初筛聚类、分版深写到 A4 PDF 落盘入库的完整发刊闭环。"""
        t0 = time.monotonic()
        tz = ZoneInfo(self.settings.app_timezone)
        _, pdf_dir = self.settings.ensure_dirs()
        runtime_llm = self.store.get_runtime_llm(self.settings.default_runtime_llm())
        router = LLMRouter(self.settings, runtime_llm)

        win_start, win_end, issue_date, win_label = compute_edition_window(
            edition_type, anchor_time=anchor_time, tz_name=self.settings.app_timezone
        )
        candidates = self.store.query_articles_in_window(win_start, win_end)
        audit_list: list[FilteredItemAudit] = list(pre_filtered_audit or [])

        fact_cards = await self._extract_fact_cards(router, candidates, tz) if candidates else {}

        valid_for_embed = [
            a for a in candidates if fact_cards.get(a.id, FactCard(article_id=a.id)).is_valid_ai_news
        ]
        embed_inputs = [
            f"{a.title}\n{fact_cards[a.id].event_core if a.id in fact_cards else a.content[:400]}"
            for a in valid_for_embed
        ]
        emb_model_tag, raw_vecs = await router.embed_texts(embed_inputs)
        emb_map: dict[str, list[float]] = {
            art.id: vec for art, vec in zip(valid_for_embed, raw_vecs)
        }

        prior_events = self.store.load_recent_published_events(win_start - timedelta(hours=72))
        clusters, cluster_filtered, shingles_map = cluster_and_reconcile_events(
            articles=candidates,
            fact_cards=fact_cards,
            embeddings=emb_map,
            embedding_model=emb_model_tag,
            prior_events=prior_events,
            window_start=win_start,
        )
        audit_list.extend(cluster_filtered)

        dim_order = get_dimension_order(edition_type)
        grouped: dict[DimensionKey, list[EventCluster]] = {d: [] for d in dim_order}
        for cl in clusters:
            grouped[cl.dimension].append(cl)

        # 按重磅层级切分批次（头版 2 篇、>=8分或多源重磅与常规单源分批），最大化分级主编省流效果
        chunk_jobs: list[tuple[DimensionKey, list[EventCluster]]] = []
        for dim in dim_order:
            dim_list = grouped[dim]
            if dim == "headline":
                for idx in range(0, len(dim_list), 2):
                    chunk_jobs.append((dim, dim_list[idx : idx + 2]))
            else:
                leads = [c for c in dim_list if c.significance_score >= 8 or len(c.articles) >= 2]
                routines = [c for c in dim_list if c.significance_score < 8 and len(c.articles) < 2]
                for sub in (leads, routines):
                    for idx in range(0, len(sub), 5):
                        chunk_jobs.append((dim, sub[idx : idx + 5]))

        sem = asyncio.Semaphore(2)

        async def _guarded_write(d: DimensionKey, chunk: list[EventCluster]) -> list[CompiledStory]:
            """控制主编模型并发度的分块撰稿包装器。"""
            async with sem:
                return await self._write_cluster_chunk(router, d, chunk, tz)

        chunk_results = await asyncio.gather(*[_guarded_write(d, c) for d, c in chunk_jobs])
        ordered_stories: list[CompiledStory] = [st for batch in chunk_results for st in batch]

        cn_name = "AI观察·早报" if edition_type == "morning" else "AI观察·晚报"
        file_tag = "早报" if edition_type == "morning" else "晚报"
        edition_id = f"{issue_date}-{edition_type}"
        pdf_filename = f"AI观察_{file_tag}_{issue_date}.pdf" if self.settings.enable_pdf_render else ""
        now_created = datetime.now(tz)
        edition = NewspaperEdition(
            id=edition_id, edition_type=edition_type, issue_date=issue_date, title=cn_name,
            window_label=win_label, window_start=win_start, window_end=win_end, created_at=now_created,
            total_raw_count=len(candidates), story_count=len(ordered_stories),
            page_count=max(1, round(len(ordered_stories) * 0.65)), pdf_filename=pdf_filename,
            stories=ordered_stories, filtered_items=audit_list[:120],
        )
        if self.settings.enable_pdf_render:
            edition.page_count = await asyncio.to_thread(
                render_edition_pdf_subprocess, edition, pdf_dir / pdf_filename
            )
        edition.colophon = router.build_colophon(time.monotonic() - t0)
        self.store.save_edition(edition)

        # 将本期已发报道写入历史事件库，驱动下一期早/晚报精准防炒冷饭与「续报」识别
        cluster_by_id = {c.cluster_id: c for c in clusters}
        for story in ordered_stories:
            cl = cluster_by_id.get(story.id)
            if cl is None:
                continue
            lead_vec = emb_map.get(cl.articles[0].id, [])
            self.store.record_published_event(
                event_id=f"{edition_id}:{story.id}",
                edition_id=edition_id,
                edition_type=edition_type,
                published_at=now_created,
                headline=story.headline,
                summary=" ".join(story.paragraphs)[:420],
                entities=cl.primary_entities,
                shingles=sorted(shingles_map.get(story.id, set()))[:120],
                urls=[a.url for a in cl.articles],
                embedding_model=emb_model_tag,
                embedding=lead_vec,
            )

        return edition
