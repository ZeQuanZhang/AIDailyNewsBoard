"""跨中英文同事件聚类与早晚报跨期防炒冷饭引擎。

采用“与模型无关的双语实体特征指纹（零常驻内存）+ 可选云端 Embedding 余弦相似度”双轨融合：
1. 将多家媒体报道同一事件的稿件合并为单一 EventCluster，按信源权威度排序保留全量事实与外链。
2. 对照近 72 小时历史已发期刊库：
   - 纯翻译搬运旧闻且无实质新指标 → 直接拦截并计入过滤透明审计清单。
   - 已有报道但补充了本土深度实测、新定价、技术拆解或官方回应 → 标记为「续报」并挂载前情摘要。
   - 发生时间早于本窗口起点超过 6 小时且往期从未收录 → 标记为「补报」。
"""

from __future__ import annotations

import hashlib
import math
import re
from datetime import datetime, timedelta

from ai_observer.models import (
    DimensionKey,
    EventCluster,
    FactCard,
    FilteredItemAudit,
    FollowupTag,
    RawArticle,
)

LATIN_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9._-]{1,24}", re.IGNORECASE)
CJK_CHUNK_RE = re.compile(r"[\u4e00-\u9fff]{2,}")
METRIC_SIGNAL_RE = re.compile(
    r"(\d+(?:\.\d+)?\s*(?:%|亿|万|美元|元|日元|B|T|GB|GiB|Token/s|FLOPs|倍|毫秒|ms))",
    re.IGNORECASE,
)
GITHUB_RELEASE_REPO_RE = re.compile(r"github\.com/([^/]+/[^/]+)/releases(?:/|$)", re.IGNORECASE)
ROLLING_BUILD_TAG_RE = re.compile(r"/releases/tag/b\d{4,}", re.IGNORECASE)


def _extract_github_release_repo(url: str) -> str:
    """识别 GitHub Release 链接对应的「owner/repo」标识，用于同窗口高频滚动构建自动合簇。"""
    m = GITHUB_RELEASE_REPO_RE.search(url or "")
    return m.group(1).lower() if m else ""

STOP_LATIN = {
    "the", "and", "for", "with", "from", "that", "this", "new", "how", "its",
    "ai", "model", "models", "llm", "news", "blog", "post", "release", "update",
}

GENERIC_ORG_ENTITIES = {
    "openai", "anthropic", "google", "deepmind", "google deepmind", "meta", "microsoft",
    "nvidia", "apple", "amazon", "aws", "xai", "mistral", "huggingface", "hugging face",
    "deepseek", "qwen", "claude", "gemini", "gpt", "grok",
    "阿里", "阿里巴巴", "阿里云", "腾讯", "字节", "字节跳动", "百度", "华为",
    "英伟达", "微软", "谷歌", "苹果", "特斯拉", "智谱", "月之暗面",
}

GENERIC_CONCEPT_ENTITIES = {
    "benchmark", "pricing", "cloud", "model", "models", "agent", "agents",
    "open-source", "opensource", "safety", "reasoning", "coding", "training",
    "research", "enterprise", "platform", "inference", "api", "llm", "agi",
    "开源", "大模型", "智能体", "推理", "训练", "算力", "芯片", "定价", "安全",
}


def _is_specific_release_entity(ent_token: str) -> bool:
    """判断 ent:xxx 特征是否属于具体模型版本或专有项目标识（排除宽泛大公司名与通用概念词）。"""
    if not ent_token.startswith("ent:"):
        return False
    raw = ent_token[4:].strip()
    if raw in GENERIC_ORG_ENTITIES or raw in GENERIC_CONCEPT_ENTITIES:
        return False
    if any(ch.isdigit() for ch in raw):
        return True
    if "-" in raw and len(raw) >= 4:
        return True
    return False


def _has_disjoint_primary_orgs(shingles_a: set[str], shingles_b: set[str]) -> bool:
    """判断两篇稿件是否分属完全无交集的不同头部厂商/主角，避免向量相似度误将不同公司新闻硬合并。"""
    orgs_a = {t[4:] for t in shingles_a if t.startswith("ent:") and t[4:] in GENERIC_ORG_ENTITIES}
    orgs_b = {t[4:] for t in shingles_b if t.startswith("ent:") and t[4:] in GENERIC_ORG_ENTITIES}
    return bool(orgs_a and orgs_b and orgs_a.isdisjoint(orgs_b))


def match_entity_with_boundary(term_lower: str, text_lower: str) -> bool:
    """对纯英文/数字词强制词边界匹配（防 NSA 误命中 transaction），中文词执行精确包含匹配。"""
    if not term_lower or not text_lower:
        return False
    if re.fullmatch(r"[a-z0-9][a-z0-9._+-]*", term_lower):
        pattern = rf"(?<![a-z0-9]){re.escape(term_lower)}(?![a-z0-9])"
        return bool(re.search(pattern, text_lower))
    return term_lower in text_lower


def score_timeline_relevance(clean_terms: list[str], headline: str, entities: list[str]) -> int:
    """仅基于标题与核心实体列表计算跨期事件脉络得分，彻底过滤正文中顺口提及大厂的噪声。"""
    hl_lower = headline.lower()
    ent_lower = " | ".join(e.lower() for e in entities)
    score = 0
    specific_hits = 0
    title_generic_hits = 0

    for term in clean_terms:
        is_generic = term in GENERIC_ORG_ENTITIES or term in GENERIC_CONCEPT_ENTITIES
        in_title = match_entity_with_boundary(term, hl_lower)
        in_ent = match_entity_with_boundary(term, ent_lower)
        if not in_title and not in_ent:
            continue
        if not is_generic:
            specific_hits += 1
            score += 6 if in_title else 4
        elif in_title:
            title_generic_hits += 1
            score += 2
        else:
            score += 1

    if specific_hits >= 1 or title_generic_hits >= 2:
        return score
    return 0


def build_bilingual_shingles(text: str, entities: list[str] | None = None) -> set[str]:
    """提取文本中的英文版本号/专有技术词与中文双字切块，生成跨模型不变的特征集合。"""
    lowered = text.lower()
    shingles: set[str] = set()
    for ent in entities or []:
        norm_ent = ent.strip().lower()
        if len(norm_ent) >= 2:
            shingles.add(f"ent:{norm_ent}")

    for match in LATIN_TOKEN_RE.findall(lowered):
        if match not in STOP_LATIN:
            shingles.add(match)

    for chunk in CJK_CHUNK_RE.findall(text):
        for idx in range(len(chunk) - 1):
            shingles.add(chunk[idx : idx + 2])
    return shingles


def jaccard_similarity(set_a: set[str], set_b: set[str]) -> float:
    """计算两个特征集合的加权相似度（融合特定版本号实体命中加成与重叠系数）。"""
    if not set_a or not set_b:
        return 0.0

    def _weight(token: str) -> float:
        """对具体模型版本实体赋予高权重，普通公司实体赋予中等权重。"""
        if _is_specific_release_entity(token):
            return 4.5
        if token.startswith("ent:"):
            return 1.8
        return 1.0

    shared = set_a & set_b
    inter = sum(_weight(t) for t in shared)
    union = sum(_weight(t) for t in (set_a | set_b))
    min_side = min(sum(_weight(t) for t in set_a), sum(_weight(t) for t in set_b))
    jaccard = inter / union if union > 0 else 0.0
    overlap = (inter / min_side) if min_side > 0 else 0.0
    score = 0.65 * jaccard + 0.35 * overlap
    if any(_is_specific_release_entity(t) for t in shared):
        score = max(score, 0.36)
    return min(1.0, score)


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """计算两个同维度 Embedding 向量的余弦相似度。"""
    # shortcut: 单用户每日约 150 篇候选文章，纯 Python 点积耗时 <5ms，百人并发以上再迁 sqlite-vec/pgvector
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def combined_event_similarity(
    shingles_a: set[str],
    shingles_b: set[str],
    vec_a: list[float] | None = None,
    vec_b: list[float] | None = None,
) -> float:
    """融合特征指纹 Jaccard 与云端向量余弦得分，严格防止不同厂商独立事件因泛向量相似被误合并。"""
    if _has_disjoint_primary_orgs(shingles_a, shingles_b):
        return 0.0
    j_score = jaccard_similarity(shingles_a, shingles_b)
    if vec_a and vec_b and len(vec_a) == len(vec_b):
        c_score = cosine_similarity(vec_a, vec_b)
        # 必须具备基本字面/实体交集，才允许向量高余弦参与同事件归并
        if j_score < 0.18 and c_score < 0.88:
            return j_score
        return max(j_score, 0.50 * j_score + 0.50 * c_score)
    return j_score


def map_to_dimension(region: str, track: str, is_top_lead: bool = False) -> DimensionKey:
    """根据地域（国内/国际）与赛道（技术/金融商业）映射到报纸对应的阅读维度。"""
    if is_top_lead:
        return "headline"
    if region == "cn" and track == "tech":
        return "cn_tech"
    if region == "cn" and track == "biz":
        return "cn_biz"
    if region != "cn" and track == "biz":
        return "intl_biz"
    return "intl_tech"


def has_substantive_new_facts(cluster_text: str, cluster_metrics: list[str], prior_summary: str) -> bool:
    """检查命中历史已发事件的新稿件是否提供了实质增量（本土实测、新硬指标、国内定价或官方回应）。"""
    followup_cues = ("实测", "测试", "回应", "澄清", "踩坑", "补充", "国内定价", "开源代码", "适配", "披露")
    new_metrics = [m for m in cluster_metrics if m and m not in prior_summary]
    if len(new_metrics) >= 2:
        return True
    if len(new_metrics) >= 1 and any(cue in cluster_text for cue in followup_cues):
        return True
    found_numbers = set(METRIC_SIGNAL_RE.findall(cluster_text))
    prior_numbers = set(METRIC_SIGNAL_RE.findall(prior_summary))
    novel_numbers = found_numbers - prior_numbers
    return len(novel_numbers) >= 2 and any(cue in cluster_text for cue in followup_cues)


def cluster_and_reconcile_events(
    articles: list[RawArticle],
    fact_cards: dict[str, FactCard],
    embeddings: dict[str, list[float]],
    embedding_model: str,
    prior_events: list[dict],
    window_start: datetime,
) -> tuple[list[EventCluster], list[FilteredItemAudit], dict[str, set[str]]]:
    """执行当期同事件多源归并、跨期防炒冷饭过滤、「续报/补报」打标及头版重磅遴选。"""
    filtered: list[FilteredItemAudit] = []
    valid_items: list[tuple[RawArticle, FactCard, set[str], list[float]]] = []

    for art in articles:
        card = fact_cards.get(art.id)
        if card is not None and not card.is_valid_ai_news:
            filtered.append(
                FilteredItemAudit(
                    title=art.title,
                    source_name=art.source_name,
                    url=art.url,
                    reason=card.reject_reason or "纯商业软文或无实质进展预热",
                )
            )
            continue
        if card is None:
            card = FactCard(
                article_id=art.id,
                event_core=art.title,
                region=art.region,
                track="tech",
                significance_score=5,
            )
        shingles = build_bilingual_shingles(f"{art.title} {card.event_core}", card.entities)
        vec = embeddings.get(art.id, [])
        valid_items.append((art, card, shingles, vec))

    # 按信源权威度（1 最高）与重要度降序排，确保一手官方源优先作为簇锚点
    valid_items.sort(key=lambda x: (x[0].authority_tier, -x[1].significance_score))

    raw_clusters: list[dict] = []
    for art, card, shingles, vec in valid_items:
        release_repo = _extract_github_release_repo(art.url)
        best_idx = -1
        best_sim = 0.0
        for idx, cl in enumerate(raw_clusters):
            if release_repo and cl["release_repo"] == release_repo:
                best_idx = idx
                break
            sim = combined_event_similarity(shingles, cl["shingles"], vec, cl["vec"])
            threshold = 0.72 if (vec and cl["vec"]) else 0.30
            if sim >= threshold and sim > best_sim:
                best_sim = sim
                best_idx = idx

        if best_idx >= 0:
            target = raw_clusters[best_idx]
            target["articles"].append(art)
            target["cards"].append(card)
            target["shingles"] |= shingles
            target["score"] = max(target["score"], card.significance_score)
        else:
            raw_clusters.append(
                {
                    "articles": [art],
                    "cards": [card],
                    "shingles": set(shingles),
                    "vec": vec,
                    "score": card.significance_score,
                    "release_repo": release_repo,
                }
            )

    final_clusters: list[EventCluster] = []
    cluster_shingles_map: dict[str, set[str]] = {}
    backfill_cutoff = window_start - timedelta(hours=6)

    for group in raw_clusters:
        group_arts: list[RawArticle] = group["articles"]
        group_cards: list[FactCard] = group["cards"]
        group_urls = {a.url for a in group_arts}
        lead_art = group_arts[0]
        lead_card = group_cards[0]

        merged_entities: list[str] = []
        merged_facts: list[str] = []
        merged_metrics: list[str] = []
        for c in group_cards:
            if c.event_core and c.event_core not in merged_facts:
                merged_facts.append(c.event_core)
            for ent in c.entities:
                if ent not in merged_entities:
                    merged_entities.append(ent)
            for m in c.hard_metrics:
                if m not in merged_metrics:
                    merged_metrics.append(m)

        # 与近 72 小时往期已见报事件比对，执行跨期防炒冷饭与「续报」识别
        matched_prior: dict | None = None
        best_prior_sim = 0.0
        for prior in prior_events:
            if group_urls & prior["urls"]:
                matched_prior = prior
                break
            use_vec = (
                group["vec"]
                if (embedding_model and prior["embedding_model"] == embedding_model)
                else []
            )
            sim = combined_event_similarity(
                group["shingles"], prior["shingles"], use_vec, prior["embedding"]
            )
            threshold = 0.72 if (use_vec and prior["embedding"]) else 0.34
            if sim >= threshold and sim > best_prior_sim:
                best_prior_sim = sim
                matched_prior = prior

        followup_tag: FollowupTag = ""
        prior_summary = ""
        combined_text = "\n".join(a.content[:1200] for a in group_arts[:3])

        if matched_prior is not None:
            # 若本事件簇的全部原文链接已在往期发过（零新增链接），直接硬拦截，严禁重复刊发为假「续报」
            if group_urls.issubset(matched_prior["urls"]):
                for a in group_arts:
                    filtered.append(
                        FilteredItemAudit(
                            title=a.title,
                            source_name=a.source_name,
                            url=a.url,
                            reason=f"跨期已刊相同原文链接（往期已报：{matched_prior['headline'][:28]}）",
                        )
                    )
                continue
            if not has_substantive_new_facts(combined_text, merged_metrics, matched_prior["summary"]):
                for a in group_arts:
                    filtered.append(
                        FilteredItemAudit(
                            title=a.title,
                            source_name=a.source_name,
                            url=a.url,
                            reason=f"跨期重复搬运旧闻（往期已报：{matched_prior['headline'][:28]}）",
                        )
                    )
                continue
            followup_tag = "续报"
            prior_summary = f"前序报道《{matched_prior['headline']}》已披露：{matched_prior['summary']}"
        else:
            earliest_pub = min(a.published_at for a in group_arts)
            if earliest_pub < backfill_cutoff:
                followup_tag = "补报"

        cid = hashlib.sha256(lead_art.url.encode("utf-8")).hexdigest()[:12]
        # 综合多源报道热度微调重要度；同仓库高频滚动构建（如 llama.cpp b13xxx）归入工程尾区不挤占头版
        is_rolling_release = bool(group["release_repo"]) and all(
            ROLLING_BUILD_TAG_RE.search(a.url) for a in group_arts
        )
        if is_rolling_release:
            effective_score = min(group["score"], 4)
        else:
            effective_score = min(10, group["score"] + (1 if len(group_arts) >= 3 else 0))
        region = "cn" if any(c.region == "cn" for c in group_cards) and lead_card.region == "cn" else lead_card.region
        dimension = map_to_dimension(region, lead_card.track, is_top_lead=False)

        cluster_shingles_map[cid] = group["shingles"]
        final_clusters.append(
            EventCluster(
                cluster_id=cid,
                dimension=dimension,
                followup_tag=followup_tag,
                prior_summary=prior_summary,
                significance_score=effective_score,
                primary_entities=merged_entities[:8],
                merged_facts=merged_facts + merged_metrics[:8],
                articles=group_arts,
            )
        )

    # 按重要度与多源覆盖度选出前 1~2 篇晋升为「头版重磅」通栏深度报道
    final_clusters.sort(key=lambda c: (-c.significance_score, -len(c.articles)))
    lead_quota = 2 if len(final_clusters) >= 5 else (1 if final_clusters else 0)
    for idx in range(lead_quota):
        final_clusters[idx].dimension = "headline"

    return final_clusters, filtered, cluster_shingles_map
