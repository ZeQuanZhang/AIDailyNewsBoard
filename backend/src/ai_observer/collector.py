"""多源异构情报并发采集、正文提纯与本地零 Token 粗筛引擎。

支持三类采集协议与直连/出站代理双通道自动分流：
1. 标准 RSS / Atom / GitHub Release Atom 订阅流解析。
2. 无 RSS 官方站与资讯站列表页抓取与正文提取（自动遵循站点 robots.txt 声明并做单站礼貌限速）。
3. 可选外部自建 Atom/RSS 桥接服务自动发现与同步。
"""

from __future__ import annotations

import asyncio
import calendar
import hashlib
import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urljoin, urlparse, urlunparse
from urllib.robotparser import RobotFileParser

import feedparser
import httpx
import trafilatura
from bs4 import BeautifulSoup
from tenacity import retry, stop_after_attempt, wait_exponential

from ai_observer.models import FilteredItemAudit, RawArticle, SourceConfig
from ai_observer.storage import ObserverStore

DEFAULT_USER_AGENT = (
    "AIDailyNewsBoard/0.1 (+https://github.com/ZeQuanZhang/AIDailyNewsBoard; personal-rss-reader)"
)

PRIMARY_REF_DOMAINS = (
    "github.com", "huggingface.co", "arxiv.org", "openai.com", "anthropic.com",
    "deepmind.google", "blog.google", "qwenlm.github.io", "modelscope.cn",
)

# 综合科技站（如 IT之家、36氪、Hacker News）本地零 Token 宽口径 AI 信号词表
AI_BROAD_KEYWORDS = re.compile(
    r"(AI|人工智能|大模型|智能体|Agent|LLM|GPT|Claude|Gemini|Qwen|千问|DeepSeek|"
    r"混元|豆包|Kimi|MiniMax|智谱|GLM|MiniCPM|Llama|Mistral|Grok|OpenAI|Anthropic|"
    r"英伟达|NVIDIA|CUDA|HBM|昇腾|算力|智算|芯片|GPU|TPU|NPU|推理|训练|强化学习|"
    r"开源权重|多模态|语音转录|具身|机器人|Robot|Optimus|宇树|vLLM|SGLang|MLX|"
    r"Transformer|MoE|Token|上下文|Hugging\s*Face|arXiv|Cursor|Trae|扣子|Copilot)",
    re.IGNORECASE,
)


def canonicalize_url(raw_url: str) -> str:
    """去除 URL 中的追踪参数与锚点，生成唯一规范化链接用于幂等去重。"""
    parsed = urlparse(raw_url.strip())
    clean_query = "&".join(
        part
        for part in parsed.query.split("&")
        if part and not part.lower().startswith(("utm_", "spm=", "from=", "ref="))
    )
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path.rstrip("/") or "/", "", clean_query, ""))


def make_article_id(url: str) -> str:
    """根据规范化 URL 生成稳定的 16 位十六进制文章主键。"""
    return hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]


def parse_entry_datetime(entry: dict, fallback: datetime) -> datetime:
    """从 RSS/Atom 条目中解析带时区的发布时间，缺失时退回抓取时刻。"""
    for struct_key in ("published_parsed", "updated_parsed", "created_parsed"):
        st = entry.get(struct_key)
        if st is not None:
            try:
                ts = calendar.timegm(st)
                return datetime.fromtimestamp(ts, tz=timezone.utc)
            except (ValueError, OverflowError, TypeError):
                continue
    for str_key in ("published", "updated"):
        raw = entry.get(str_key)
        if isinstance(raw, str) and raw.strip():
            try:
                dt = parsedate_to_datetime(raw.strip())
                return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
            except (ValueError, TypeError):
                try:
                    dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
                    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    continue
    return fallback


def extract_outbound_primary_links(html_text: str, base_url: str) -> list[str]:
    """从网页 HTML 中提取指向 GitHub、Hugging Face、arXiv 等官方一手源的链接。"""
    if not html_text:
        return []
    soup = BeautifulSoup(html_text, "html.parser")
    found: list[str] = []
    seen: set[str] = set()
    for tag in soup.find_all("a", href=True):
        href = urljoin(base_url, str(tag["href"]).strip())
        host = urlparse(href).netloc.lower()
        if any(dom in host for dom in PRIMARY_REF_DOMAINS):
            clean = canonicalize_url(href)
            if clean not in seen:
                seen.add(clean)
                found.append(clean)
    return found[:8]


def clean_html_to_text(html_text: str, url: str = "") -> str:
    """优先使用 trafilatura 提纯网页正文，失败时降级为 BeautifulSoup 段落提取。"""
    if not html_text.strip():
        return ""
    extracted = trafilatura.extract(
        html_text,
        url=url or None,
        include_tables=True,
        include_comments=False,
        favor_recall=True,
    )
    if extracted and len(extracted.strip()) >= 80:
        return extracted.strip()
    soup = BeautifulSoup(html_text, "html.parser")
    for bad in soup(["script", "style", "nav", "footer", "noscript"]):
        bad.decompose()
    text = "\n".join(line.strip() for line in soup.get_text("\n").splitlines() if line.strip())
    return text[:12000]


def passes_broad_ai_filter(source: SourceConfig, title: str, content: str) -> bool:
    """对综合科技媒体做本地零 Token 宽口径相关性过滤，垂直 AI 信源无条件放行。"""
    if source.is_ai_only:
        return True
    sample = f"{title}\n{content[:600]}"
    return bool(AI_BROAD_KEYWORDS.search(sample))


def extract_html_published_at(page_html: str, url: str, fallback: datetime) -> datetime:
    """从网页元数据（trafilatura / meta / time）提取文章真实发布日期，防止历史旧博文混入今日窗口。"""
    try:
        meta = trafilatura.extract_metadata(page_html, default_url=url)
        if meta is not None and getattr(meta, "date", None):
            raw_date = str(meta.date).strip()[:10]
            parsed = datetime.strptime(raw_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if parsed.date() == fallback.date():
                return fallback
            return parsed.replace(hour=12, minute=0, second=0)
    except Exception:
        pass
    iso_match = re.search(
        r'(?:article:published_time|datePublished)["\'\s:=]+["\']?(\d{4}-\d{2}-\d{2})',
        page_html,
        re.IGNORECASE,
    )
    if iso_match:
        try:
            parsed = datetime.strptime(iso_match.group(1), "%Y-%m-%d").replace(tzinfo=timezone.utc)
            if parsed.date() == fallback.date():
                return fallback
            return parsed.replace(hour=12, minute=0, second=0)
        except ValueError:
            pass
    return fallback


class NewsCollector:
    """支持直连与出站代理分流、遵循 robots.txt 协议与单站限速的合规采集器。"""

    def __init__(
        self,
        store: ObserverStore,
        proxy_url: str = "",
        wewe_rss_url: str = "",
        user_agent: str = DEFAULT_USER_AGENT,
        respect_robots: bool = True,
    ) -> None:
        """初始化存储句柄、可选出站代理地址、透明 User-Agent 及 robots.txt 检查缓存。"""
        self.store = store
        self.proxy_url = proxy_url.strip()
        self.wewe_rss_url = wewe_rss_url.strip().rstrip("/")
        self.user_agent = user_agent.strip() or DEFAULT_USER_AGENT
        self.respect_robots = respect_robots
        self._robots_cache: dict[str, RobotFileParser | None] = {}

    def _build_client(self, use_proxy: bool) -> httpx.AsyncClient:
        """按信源配置创建异步 HTTP 客户端（未开启代理的信源强制忽略环境代理直接连接）。"""
        proxy = self.proxy_url if (use_proxy and self.proxy_url) else None
        return httpx.AsyncClient(
            proxy=proxy,
            trust_env=False,
            timeout=httpx.Timeout(20.0, connect=10.0),
            follow_redirects=True,
            headers={"User-Agent": self.user_agent},
        )

    async def _is_allowed_by_robots(self, client: httpx.AsyncClient, target_url: str) -> bool:
        """按 RFC 9309 拉取并缓存目标站点 robots.txt，校验当前网页路径是否允许抓取。"""
        if not self.respect_robots:
            return True
        parsed = urlparse(target_url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if origin not in self._robots_cache:
            rp = RobotFileParser()
            try:
                resp = await client.get(f"{origin}/robots.txt", timeout=6.0)
                if resp.status_code == 200 and "text" in resp.headers.get("content-type", "text"):
                    rp.parse(resp.text.splitlines())
                    self._robots_cache[origin] = rp
                else:
                    self._robots_cache[origin] = None
            except Exception:
                self._robots_cache[origin] = None
        cached = self._robots_cache.get(origin)
        if cached is None:
            return True
        return cached.can_fetch(self.user_agent, target_url)

    @retry(stop=stop_after_attempt(2), wait=wait_exponential(multiplier=1, min=1, max=4), reraise=True)
    async def _fetch_text(self, client: httpx.AsyncClient, url: str) -> str:
        """使用 tenacity 自动退避重试拉取目标 URL 文本响应。"""
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.text

    async def sync_wewe_rss_sources(self) -> int:
        """自动扫描 WeWe-RSS 已订阅的微信公众号列表并同步注册到信源库。"""
        if not self.wewe_rss_url:
            return 0
        added = 0
        async with self._build_client(use_proxy=False) as client:
            try:
                resp = await client.get(f"{self.wewe_rss_url}/feeds")
                resp.raise_for_status()
                feeds = resp.json()
            except Exception:
                return 0
        if not isinstance(feeds, list):
            return 0
        existing_ids = {s.id for s in self.store.list_sources()}
        for item in feeds:
            feed_id = str(item.get("id", "")).strip()
            name = str(item.get("name", "")).strip()
            if not feed_id or not name:
                continue
            src_id = f"wewe-{feed_id}"
            if src_id in existing_ids:
                continue
            self.store.upsert_source(
                SourceConfig(
                    id=src_id,
                    name=f"{name}（公众号）",
                    category="公众号深度源",
                    region="cn",
                    fetch_mode="wewe_rss",
                    url=f"{self.wewe_rss_url}/feeds/{feed_id}.atom",
                    authority_tier=2,
                    use_proxy=False,
                    is_ai_only=False,
                )
            )
            added += 1
        return added

    async def _collect_rss_source(
        self, source: SourceConfig, now: datetime
    ) -> tuple[list[RawArticle], list[FilteredItemAudit]]:
        """抓取并解析单个 RSS/Atom 或 WeWe-RSS 信源，必要时回源补抓完整正文。"""
        articles: list[RawArticle] = []
        filtered: list[FilteredItemAudit] = []
        async with self._build_client(source.use_proxy) as client:
            xml_text = await self._fetch_text(client, source.url)
            parsed = feedparser.parse(xml_text)
            for entry in parsed.entries[:25]:
                link = canonicalize_url(str(entry.get("link", "")).strip())
                title = BeautifulSoup(str(entry.get("title", "")), "html.parser").get_text(" ").strip()
                if not link or not title:
                    continue
                art_id = make_article_id(link)
                if self.store.has_raw_article(art_id):
                    continue
                raw_html = ""
                if entry.get("content"):
                    raw_html = str(entry["content"][0].get("value", ""))
                elif entry.get("summary"):
                    raw_html = str(entry.get("summary", ""))

                body_text = clean_html_to_text(raw_html, link)
                outbound = extract_outbound_primary_links(raw_html, link)
                if (
                    len(body_text) < 220
                    and not link.endswith(".atom")
                    and await self._is_allowed_by_robots(client, link)
                ):
                    try:
                        await asyncio.sleep(0.4)
                        page_html = await self._fetch_text(client, link)
                        full_text = clean_html_to_text(page_html, link)
                        if len(full_text) > len(body_text):
                            body_text = full_text
                        outbound = outbound or extract_outbound_primary_links(page_html, link)
                    except Exception:
                        pass

                if not passes_broad_ai_filter(source, title, body_text):
                    filtered.append(
                        FilteredItemAudit(
                            title=title,
                            source_name=source.name,
                            url=link,
                            reason="泛科技非AI资讯（本地宽口径粗筛剔除）",
                        )
                    )
                    continue

                articles.append(
                    RawArticle(
                        id=make_article_id(link),
                        source_id=source.id,
                        source_name=source.name,
                        region=source.region,
                        authority_tier=source.authority_tier,
                        title=title,
                        url=link,
                        published_at=parse_entry_datetime(entry, now),
                        fetched_at=now,
                        content=(body_text or title)[:12000],
                        outbound_links=outbound,
                    )
                )
        return articles, filtered

    async def _collect_html_list_source(
        self, source: SourceConfig, now: datetime
    ) -> tuple[list[RawArticle], list[FilteredItemAudit]]:
        """针对无标准 RSS 的站点（如 AIBase、Anthropic、xAI、晚点、HF Papers）提取文章链接并抓取正文。"""
        articles: list[RawArticle] = []
        filtered: list[FilteredItemAudit] = []
        base_host = urlparse(source.url).netloc
        async with self._build_client(source.use_proxy) as client:
            if not await self._is_allowed_by_robots(client, source.url):
                return [], [
                    FilteredItemAudit(
                        title=source.name, source_name=source.name,
                        url=source.url, reason="站点 robots.txt 声明禁止列表抓取，已合规跳过",
                    )
                ]
            index_html = await self._fetch_text(client, source.url)
            soup = BeautifulSoup(index_html, "html.parser")
            candidates: list[tuple[str, str]] = []
            seen_urls: set[str] = set()
            for a_tag in soup.find_all("a", href=True):
                href = canonicalize_url(urljoin(source.url, str(a_tag["href"])))
                if urlparse(href).netloc != base_host or href == canonicalize_url(source.url):
                    continue
                path = urlparse(href).path.lower()
                if any(bad in path for bad in ("/tag/", "/tags/", "/topic/", "/topics/", "/category/", "/features", "/author/")):
                    continue
                if not any(seg in path for seg in ("/news/", "/post/", "/papers/", "/blog/", "/detail/", "/p/", "/zh-cn/news")):
                    continue
                title = " ".join(a_tag.get_text(" ").split()).strip()
                if len(title) < 8 or href in seen_urls:
                    continue
                seen_urls.add(href)
                candidates.append((title[:160], href))
                if len(candidates) >= 14:
                    break

            for title, link in candidates:
                if self.store.has_raw_article(make_article_id(link)):
                    continue
                if not await self._is_allowed_by_robots(client, link):
                    continue
                try:
                    await asyncio.sleep(0.5)
                    page_html = await self._fetch_text(client, link)
                except Exception:
                    continue
                body = clean_html_to_text(page_html, link)
                if len(body) < 80:
                    continue
                if not passes_broad_ai_filter(source, title, body):
                    filtered.append(
                        FilteredItemAudit(
                            title=title,
                            source_name=source.name,
                            url=link,
                            reason="泛科技非AI资讯（本地宽口径粗筛剔除）",
                        )
                    )
                    continue
                articles.append(
                    RawArticle(
                        id=make_article_id(link),
                        source_id=source.id,
                        source_name=source.name,
                        region=source.region,
                        authority_tier=source.authority_tier,
                        title=title,
                        url=link,
                        published_at=extract_html_published_at(page_html, link, now),
                        fetched_at=now,
                        content=body[:12000],
                        outbound_links=extract_outbound_primary_links(page_html, link),
                    )
                )
        return articles, filtered

    async def collect_all_enabled(self, concurrency: int = 8) -> dict:
        """并发执行所有已启用信源的采集入库，并更新每个信源的健康状态与错误原因。"""
        await self.sync_wewe_rss_sources()
        enabled_sources = [s for s in self.store.list_sources() if s.enabled]
        sem = asyncio.Semaphore(concurrency)
        now = datetime.now(timezone.utc)
        all_filtered: list[FilteredItemAudit] = []
        total_inserted = 0
        succeeded = 0
        failed = 0

        async def _worker(src: SourceConfig) -> None:
            """受信号量并发限制的单信源抓取任务包装器。"""
            nonlocal total_inserted, succeeded, failed
            async with sem:
                try:
                    if src.fetch_mode in {"rss", "wewe_rss"}:
                        arts, flt = await self._collect_rss_source(src, now)
                    else:
                        arts, flt = await self._collect_html_list_source(src, now)
                    inserted = self.store.save_raw_articles(arts)
                    total_inserted += inserted
                    all_filtered.extend(flt)
                    src.last_fetched_at = now
                    src.last_error = ""
                    src.recent_count = len(arts)
                    succeeded += 1
                except Exception as exc:
                    src.last_fetched_at = now
                    src.last_error = f"{type(exc).__name__}: {str(exc)[:180]}"
                    failed += 1
                self.store.upsert_source(src)

        await asyncio.gather(*[_worker(s) for s in enabled_sources])
        return {
            "total_sources": len(enabled_sources),
            "succeeded_sources": succeeded,
            "failed_sources": failed,
            "inserted_articles": total_inserted,
            "filtered_items": all_filtered,
        }
