"""SQLite（WAL 模式）持久化存储层模块。

负责管理五大核心数据表：
1. sources: 信源配置、开关状态与最近抓取健康度。
2. raw_articles: 采集并提纯后的原始资讯全文（按规范化 URL 防重）。
3. published_events: 历史各期已发报道的事件指纹与向量记录（支撑跨期防炒冷饭与「续报」判定）。
4. editions: 已编译落盘的早报/晚报全量结构化 JSON 与 PDF 文件索引。
5. runtime_kv: 运行时热切换的三槽位大模型配置。
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from ai_observer.config import RuntimeLLMSettings
from ai_observer.dedup import score_timeline_relevance
from ai_observer.models import (
    EditionSummary,
    NewspaperEdition,
    RawArticle,
    SourceConfig,
    StorySearchHit,
)


class ObserverStore:
    """基于单文件 SQLite WAL 的新闻日报存储仓库。"""

    def __init__(self, db_path: Path) -> None:
        """初始化存储路径并创建或升级全部所需的 SQLite 表结构。"""
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        """创建启用 WAL 并发读写与字典行模式的数据库连接上下文。"""
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_schema(self) -> None:
        """幂等初始化数据库表与时间索引。"""
        with self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sources (
                    id TEXT PRIMARY KEY,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS raw_articles (
                    id TEXT PRIMARY KEY,
                    url TEXT UNIQUE NOT NULL,
                    source_id TEXT NOT NULL,
                    published_ts REAL NOT NULL,
                    fetched_ts REAL NOT NULL,
                    payload_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_raw_pub ON raw_articles(published_ts);
                CREATE INDEX IF NOT EXISTS idx_raw_fetch ON raw_articles(fetched_ts);

                CREATE TABLE IF NOT EXISTS published_events (
                    event_id TEXT PRIMARY KEY,
                    edition_id TEXT NOT NULL,
                    edition_type TEXT NOT NULL,
                    published_ts REAL NOT NULL,
                    headline TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    entities_json TEXT NOT NULL,
                    shingles_json TEXT NOT NULL,
                    embedding_model TEXT NOT NULL DEFAULT '',
                    embedding_json TEXT NOT NULL DEFAULT '[]',
                    urls_json TEXT NOT NULL DEFAULT '[]'
                );
                CREATE INDEX IF NOT EXISTS idx_pub_events_ts ON published_events(published_ts);

                CREATE TABLE IF NOT EXISTS editions (
                    id TEXT PRIMARY KEY,
                    edition_type TEXT NOT NULL,
                    issue_date TEXT NOT NULL,
                    created_ts REAL NOT NULL,
                    summary_json TEXT NOT NULL,
                    full_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_editions_ts ON editions(created_ts DESC);

                CREATE TABLE IF NOT EXISTS runtime_kv (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );
                """
            )

    def seed_sources(self, defaults: list[SourceConfig]) -> int:
        """将默认种子信源幂等写入数据库，不覆盖用户已手动修改过的开关状态。"""
        inserted = 0
        with self._conn() as conn:
            for src in defaults:
                cur = conn.execute("SELECT 1 FROM sources WHERE id = ?", (src.id,))
                if cur.fetchone() is None:
                    conn.execute(
                        "INSERT INTO sources (id, payload_json) VALUES (?, ?)",
                        (src.id, src.model_dump_json()),
                    )
                    inserted += 1
        return inserted

    def list_sources(self) -> list[SourceConfig]:
        """按分类与名称排序返回全部已注册信源配置。"""
        with self._conn() as conn:
            rows = conn.execute("SELECT payload_json FROM sources").fetchall()
        items = [SourceConfig.model_validate_json(r["payload_json"]) for r in rows]
        return sorted(items, key=lambda s: (s.category, s.authority_tier, s.name))

    def upsert_source(self, source: SourceConfig) -> SourceConfig:
        """新增或更新单个信源配置与抓取状态。"""
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO sources (id, payload_json) VALUES (?, ?)
                ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json
                """,
                (source.id, source.model_dump_json()),
            )
        return source

    def delete_source(self, source_id: str) -> bool:
        """按信源 ID 删除指定信源，成功删除返回 True。"""
        with self._conn() as conn:
            cur = conn.execute("DELETE FROM sources WHERE id = ?", (source_id,))
            return cur.rowcount > 0

    def has_raw_article(self, article_id: str) -> bool:
        """检查指定规范化主键的文章是否已在本地库中，避免重复回源请求原站点详情页。"""
        with self._conn() as conn:
            return conn.execute("SELECT 1 FROM raw_articles WHERE id = ?", (article_id,)).fetchone() is not None

    def prune_expired_raw_articles(self, keep_days: int = 14) -> int:
        """定期清理超过保留天数的临时原始正文缓存，落实数据最小化留存并控制数据库体积。"""
        if keep_days <= 0:
            return 0
        cutoff_ts = datetime.now(timezone.utc).timestamp() - keep_days * 86400.0
        with self._conn() as conn:
            cur = conn.execute("DELETE FROM raw_articles WHERE fetched_ts < ?", (cutoff_ts,))
            return cur.rowcount

    def save_raw_articles(self, articles: list[RawArticle]) -> int:
        """批量保存新抓取的原始文章，按 URL 自动忽略已入库旧条目，返回新增篇数。"""
        added = 0
        with self._conn() as conn:
            for art in articles:
                pub_ts = art.published_at.astimezone(timezone.utc).timestamp()
                fetch_ts = art.fetched_at.astimezone(timezone.utc).timestamp()
                cur = conn.execute(
                    "INSERT OR IGNORE INTO raw_articles (id, url, source_id, published_ts, fetched_ts, payload_json) VALUES (?, ?, ?, ?, ?, ?)",
                    (art.id, art.url, art.source_id, pub_ts, fetch_ts, art.model_dump_json()),
                )
                if cur.rowcount > 0:
                    added += 1
        return added

    def query_articles_in_window(
        self, window_start: datetime, window_end: datetime, lookback_hours_for_backfill: int = 36
    ) -> list[RawArticle]:
        """查询覆盖窗口内的候选原始文章（含在窗口内首次抓到的近期补报候选）。"""
        start_ts = window_start.astimezone(timezone.utc).timestamp()
        end_ts = window_end.astimezone(timezone.utc).timestamp()
        backfill_floor_ts = start_ts - lookback_hours_for_backfill * 3600.0
        with self._conn() as conn:
            rows = conn.execute(
                """
                SELECT payload_json FROM raw_articles
                WHERE (published_ts >= ? AND published_ts <= ?)
                   OR (fetched_ts >= ? AND fetched_ts <= ? AND published_ts >= ?)
                ORDER BY published_ts DESC
                """,
                (start_ts, end_ts, start_ts, end_ts, backfill_floor_ts),
            ).fetchall()
        return [RawArticle.model_validate_json(r["payload_json"]) for r in rows]

    def record_published_event(
        self,
        event_id: str,
        edition_id: str,
        edition_type: str,
        published_at: datetime,
        headline: str,
        summary: str,
        entities: list[str],
        shingles: list[str],
        urls: list[str],
        embedding_model: str = "",
        embedding: list[float] | None = None,
    ) -> None:
        """记录已发期刊中的单个事件指纹，供后续晚报/次日早报做跨期防重与续报关联。"""
        pub_ts = published_at.astimezone(timezone.utc).timestamp()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO published_events
                (event_id, edition_id, edition_type, published_ts, headline, summary,
                 entities_json, shingles_json, embedding_model, embedding_json, urls_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event_id,
                    edition_id,
                    edition_type,
                    pub_ts,
                    headline,
                    summary,
                    json.dumps(entities, ensure_ascii=False),
                    json.dumps(shingles, ensure_ascii=False),
                    embedding_model,
                    json.dumps(embedding or []),
                    json.dumps(urls, ensure_ascii=False),
                ),
            )

    def load_recent_published_events(self, since: datetime) -> list[dict]:
        """读取指定时间以来已见报的历史事件指纹列表。"""
        since_ts = since.astimezone(timezone.utc).timestamp()
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM published_events WHERE published_ts >= ? ORDER BY published_ts DESC",
                (since_ts,),
            ).fetchall()
        results: list[dict] = []
        for row in rows:
            results.append(
                {
                    "event_id": row["event_id"],
                    "edition_id": row["edition_id"],
                    "edition_type": row["edition_type"],
                    "headline": row["headline"],
                    "summary": row["summary"],
                    "entities": json.loads(row["entities_json"]),
                    "shingles": set(json.loads(row["shingles_json"])),
                    "embedding_model": row["embedding_model"],
                    "embedding": json.loads(row["embedding_json"]),
                    "urls": set(json.loads(row["urls_json"])),
                }
            )
        return results

    def save_edition(self, edition: NewspaperEdition) -> None:
        """保存整期已编译完成的早报或晚报对象。"""
        summary = EditionSummary(
            **edition.model_dump(
                exclude={
                    "window_start",
                    "window_end",
                    "total_raw_count",
                    "colophon",
                    "stories",
                    "filtered_items",
                }
            )
        )
        created_ts = edition.created_at.astimezone(timezone.utc).timestamp()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO editions
                (id, edition_type, issue_date, created_ts, summary_json, full_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    edition.id,
                    edition.edition_type,
                    edition.issue_date,
                    created_ts,
                    summary.model_dump_json(),
                    edition.model_dump_json(),
                ),
            )

    def list_editions(self, limit: int = 60, query: str = "") -> list[EditionSummary]:
        """列出历史期刊摘要清单，支持按关键词全文过滤期刊内容。"""
        with self._conn() as conn:
            if query.strip():
                rows = conn.execute(
                    "SELECT summary_json FROM editions WHERE full_json LIKE ? ORDER BY created_ts DESC LIMIT ?",
                    (f"%{query.strip()}%", limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT summary_json FROM editions ORDER BY created_ts DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        return [EditionSummary.model_validate_json(r["summary_json"]) for r in rows]

    def get_edition(self, edition_id: str) -> NewspaperEdition | None:
        """按期刊 ID 获取包含全量报道与图表的单期详情。"""
        with self._conn() as conn:
            row = conn.execute(
                "SELECT full_json FROM editions WHERE id = ?", (edition_id,)
            ).fetchone()
        if row is None:
            return None
        return NewspaperEdition.model_validate_json(row["full_json"])

    def search_stories_across_editions(
        self,
        terms: list[str],
        exclude_edition_id: str = "",
        exclude_story_id: str = "",
        limit: int = 30,
    ) -> list[StorySearchHit]:
        """在历史全部已发期刊中按实体或关键词跨期检索匹配的报道脉络并按时间倒序返回。"""
        clean_terms = [t.strip().lower() for t in terms if len(t.strip()) >= 2]
        if not clean_terms:
            return []

        with self._conn() as conn:
            rows = conn.execute(
                "SELECT full_json FROM editions ORDER BY created_ts DESC LIMIT 90"
            ).fetchall()

        hits: list[StorySearchHit] = []
        for row in rows:
            ed = NewspaperEdition.model_validate_json(row["full_json"])
            for st in ed.stories:
                if ed.id == exclude_edition_id and st.id == exclude_story_id:
                    continue
                haystack = f"{st.headline}\n{' '.join(st.entities)}\n{' '.join(st.paragraphs)}".lower()
                if any(term in haystack for term in clean_terms):
                    excerpt = st.paragraphs[0][:140] + ("…" if st.paragraphs and len(st.paragraphs[0]) > 140 else "")
                    hits.append(
                        StorySearchHit(
                            edition_id=ed.id,
                            edition_title=ed.title,
                            edition_type=ed.edition_type,
                            issue_date=ed.issue_date,
                            story_id=st.id,
                            dimension=st.dimension,
                            followup_tag=st.followup_tag,
                            dateline=st.dateline,
                            headline=st.headline,
                            excerpt=excerpt,
                        )
                    )
                    if len(hits) >= limit:
                        return hits
        return hits

    def find_story_timeline(
        self,
        terms: list[str],
        exclude_edition_id: str = "",
        exclude_story_id: str = "",
        limit: int = 12,
    ) -> list[StorySearchHit]:
        """按专有实体加权与词边界精准检索同事件历史脉络，彻底剔除泛用大厂词正文噪声。"""
        seen: set[str] = set()
        clean_terms: list[str] = []
        for raw in terms:
            t = raw.strip().lower()
            if len(t) >= 2 and t not in seen:
                seen.add(t)
                clean_terms.append(t)
        if not clean_terms:
            return []

        with self._conn() as conn:
            rows = conn.execute(
                "SELECT full_json, created_ts FROM editions ORDER BY created_ts DESC LIMIT 90"
            ).fetchall()

        scored: list[tuple[int, int, float, StorySearchHit]] = []
        for row in rows:
            ed = NewspaperEdition.model_validate_json(row["full_json"])
            is_prior_edition = 1 if (exclude_edition_id and ed.id != exclude_edition_id) else 0
            created_ts = float(row["created_ts"] or 0.0)
            for st in ed.stories:
                if ed.id == exclude_edition_id and st.id == exclude_story_id:
                    continue
                rel_score = score_timeline_relevance(clean_terms, st.headline, st.entities)
                if rel_score < 4:
                    continue
                excerpt = st.paragraphs[0][:130] + ("…" if st.paragraphs and len(st.paragraphs[0]) > 130 else "")
                hit = StorySearchHit(
                    edition_id=ed.id,
                    edition_title=ed.title,
                    edition_type=ed.edition_type,
                    issue_date=ed.issue_date,
                    story_id=st.id,
                    dimension=st.dimension,
                    followup_tag=st.followup_tag,
                    dateline=st.dateline,
                    headline=st.headline,
                    excerpt=excerpt,
                )
                # 排序优先级：相关性高优先 > 往期前情优先于同刊关联 > 出刊时间倒序
                scored.append((rel_score, is_prior_edition, created_ts, hit))

        scored.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
        return [item[3] for item in scored[:limit]]

    def get_runtime_llm(self, default: RuntimeLLMSettings) -> RuntimeLLMSettings:
        """读取持久化在数据库中的运行时三槽位大模型配置，未设置时返回默认值。"""
        with self._conn() as conn:
            row = conn.execute(
                "SELECT value_json FROM runtime_kv WHERE key = 'runtime_llm'"
            ).fetchone()
        if row is None:
            return default
        return RuntimeLLMSettings.model_validate_json(row["value_json"])

    def save_runtime_llm(self, cfg: RuntimeLLMSettings) -> RuntimeLLMSettings:
        """保存用户在客户端热切换后的三槽位大模型配置。"""
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO runtime_kv (key, value_json) VALUES ('runtime_llm', ?)
                ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
                """,
                (cfg.model_dump_json(),),
            )
        return cfg
