"""核心领域数据模型定义模块。

定义从信源配置、原始抓取文章、结构化事实卡片、跨源事件簇，
到成稿报道、矢量图表规格及整期早晚报元数据的全部强类型结构。
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

EditionType = Literal["morning", "evening"]
RegionType = Literal["cn", "global"]
TopicTrack = Literal["tech", "biz"]
DimensionKey = Literal["headline", "intl_tech", "cn_tech", "intl_biz", "cn_biz"]
FollowupTag = Literal["", "续报", "补报"]
ChartKind = Literal["none", "bar", "line", "table", "timeline"]

MORNING_DIMENSION_ORDER: list[DimensionKey] = [
    "headline",
    "intl_tech",
    "cn_tech",
    "intl_biz",
    "cn_biz",
]

EVENING_DIMENSION_ORDER: list[DimensionKey] = [
    "headline",
    "cn_tech",
    "intl_tech",
    "cn_biz",
    "intl_biz",
]

DIMENSION_LABELS: dict[DimensionKey, tuple[str, str]] = {
    "headline": ("头版重磅", "LEAD REPORTS"),
    "intl_tech": ("国际 · 技术", "GLOBAL / TECHNOLOGY & SYSTEMS"),
    "cn_tech": ("国内 · 技术", "CHINA / MODELS & ENGINEERING"),
    "intl_biz": ("国际 · 金融与商业", "GLOBAL / MARKETS & GOVERNANCE"),
    "cn_biz": ("国内 · 金融与政策", "CHINA / INDUSTRY & POLICY"),
}


def get_dimension_order(edition_type: EditionType) -> list[DimensionKey]:
    """根据早报或晚报类型返回对应的四象限阅读动线顺序。"""
    if edition_type == "morning":
        return list(MORNING_DIMENSION_ORDER)
    return list(EVENING_DIMENSION_ORDER)


class SourceConfig(BaseModel):
    """单个新闻信源的配置与抓取健康状态。"""

    id: str
    name: str
    category: str
    region: RegionType
    fetch_mode: Literal["rss", "html_list", "wewe_rss"] = "rss"
    url: str
    authority_tier: int = Field(default=2, ge=1, le=3)
    use_proxy: bool = False
    is_ai_only: bool = True
    enabled: bool = True
    last_fetched_at: datetime | None = None
    last_error: str = ""
    recent_count: int = 0


class SourceCreateRequest(BaseModel):
    """客户端新增自定义信源时的请求载荷。"""

    name: str
    category: str = "custom"
    region: RegionType = "global"
    fetch_mode: Literal["rss", "html_list", "wewe_rss"] = "rss"
    url: str
    use_proxy: bool = True
    is_ai_only: bool = True


class RawArticle(BaseModel):
    """从信源抓取并完成正文提纯后的单篇原始资讯。"""

    id: str
    source_id: str
    source_name: str
    region: RegionType
    authority_tier: int = 2
    title: str
    url: str
    published_at: datetime
    fetched_at: datetime
    content: str
    outbound_links: list[str] = Field(default_factory=list)


class FactCard(BaseModel):
    """初筛模型从单篇或同簇文章中提纯出的结构化事实卡片。"""

    article_id: str
    is_valid_ai_news: bool = True
    reject_reason: str = ""
    event_core: str = ""
    entities: list[str] = Field(default_factory=list)
    region: RegionType = "global"
    track: TopicTrack = "tech"
    occurred_time_note: str = ""
    hard_metrics: list[str] = Field(default_factory=list)
    significance_score: int = Field(default=5, ge=1, le=10)


class EventCluster(BaseModel):
    """同一新闻事件经多源归并后的待撰稿事件簇。"""

    cluster_id: str
    dimension: DimensionKey
    followup_tag: FollowupTag = ""
    prior_summary: str = ""
    significance_score: int = 5
    primary_entities: list[str] = Field(default_factory=list)
    merged_facts: list[str] = Field(default_factory=list)
    articles: list[RawArticle] = Field(default_factory=list)


class ChartSeries(BaseModel):
    """折线图或多序列对比图的单条数据序列。"""

    name: str
    values: list[float]


class ChartSpec(BaseModel):
    """由主编模型提取、交由后端确定性矢量引擎渲染的图表或三线表规格。"""

    kind: ChartKind = "none"
    title: str = ""
    subtitle: str = ""
    unit: str = ""
    categories: list[str] = Field(default_factory=list)
    values: list[float] = Field(default_factory=list)
    highlight_index: int = -1
    series: list[ChartSeries] = Field(default_factory=list)
    headers: list[str] = Field(default_factory=list)
    rows: list[list[str]] = Field(default_factory=list)
    timeline_nodes: list[dict[str, str]] = Field(default_factory=list)
    source_note: str = ""


class SourceRef(BaseModel):
    """单篇成稿报道绑定的原始出处引用（仅供手机端隐式溯源抽屉使用，不印入 PDF）。"""

    source_name: str
    title: str
    url: str
    published_at: str


class CompiledStory(BaseModel):
    """完成主编深写、文风质检与矢量图表渲染后的单篇正式报纸报道。"""

    id: str
    dimension: DimensionKey
    followup_tag: FollowupTag = ""
    dateline: str
    headline: str
    brief: str = ""
    significance_score: int | None = Field(default=None, ge=1, le=10)
    paragraphs: list[str]
    entities: list[str] = Field(default_factory=list)
    chart: ChartSpec | None = None
    visual_html: str = ""
    sources: list[SourceRef] = Field(default_factory=list)


class EditionColophon(BaseModel):
    """报尾出版铭牌：记录当期真实模型配置、精确 Token 耗量、折算费用与编译耗时。"""

    extractor_model: str = ""
    editor_model: str = ""
    llm_calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    thinking_tokens: int = 0
    total_tokens: int = 0
    estimated_cost_usd: float = 0.0
    estimated_cost_jpy: float = 0.0
    compile_duration_sec: float = 0.0


class StorySearchHit(BaseModel):
    """跨期全文报道检索与事件历史脉络串读命中的单篇摘要。"""

    edition_id: str
    edition_title: str
    edition_type: EditionType
    issue_date: str
    story_id: str
    dimension: DimensionKey
    followup_tag: FollowupTag = ""
    dateline: str
    headline: str
    excerpt: str


class FilteredItemAudit(BaseModel):
    """被本地粗筛、软文识别或跨期防重剔除的透明审计记录。"""

    title: str
    source_name: str
    url: str
    reason: str


class EditionSummary(BaseModel):
    """期刊列表展示用的轻量元数据摘要。"""

    id: str
    edition_type: EditionType
    issue_date: str
    title: str
    window_label: str
    created_at: datetime
    story_count: int
    page_count: int
    pdf_filename: str


class NewspaperEdition(EditionSummary):
    """包含全量报道正文、图表、出版铭牌与过滤审计日志的完整单期报纸对象。"""

    window_start: datetime
    window_end: datetime
    total_raw_count: int = 0
    colophon: EditionColophon = Field(default_factory=EditionColophon)
    stories: list[CompiledStory] = Field(default_factory=list)
    filtered_items: list[FilteredItemAudit] = Field(default_factory=list)
