"""北京时间早晚双刊与后台静默巡检定时调度器模块。

严格执行以下排期：
1. 每 60 分钟后台静默拉取全量已启用信源入库（含周末持续采集累积）。
2. 周一至周五北京时间 07:42 启动早报截稿补抓与编撰（周一自动合并周五 18:00 以来 62 小时全量情报），08:00 前准点出刊。
3. 周一至周五北京时间 17:42 启动晚报截稿补抓与编撰（自动比对当日早报防重并标注「续报」），18:00 前准点出刊。
"""

from __future__ import annotations

import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

from ai_observer.collector import NewsCollector
from ai_observer.config import AppSettings
from ai_observer.editor import EditorialPipeline
from ai_observer.models import EditionType
from ai_observer.storage import ObserverStore

logger = logging.getLogger("ai_observer.scheduler")


class PublishCoordinator:
    """统一管理采集任务锁、发刊状态跟踪与 APScheduler 定时触发器的协调器。"""

    def __init__(self, settings: AppSettings, store: ObserverStore) -> None:
        """初始化采集器、主编流水线与运行状态看板。"""
        self.settings = settings
        self.store = store
        self.collector = NewsCollector(
            store=store,
            proxy_url=settings.outbound_proxy_url,
            wewe_rss_url=settings.wewe_rss_base_url,
            user_agent=settings.collector_user_agent,
            respect_robots=settings.respect_robots_txt,
        )
        self.pipeline = EditorialPipeline(settings=settings, store=store)
        self.tz = ZoneInfo(settings.app_timezone)
        self.scheduler = AsyncIOScheduler(timezone=self.tz)
        self.current_job: dict[str, str | bool] = {
            "running": False,
            "stage": "idle",
            "last_edition_id": "",
            "last_error": "",
            "updated_at": "",
        }

    def _update_status(
        self, running: bool, stage: str, last_edition_id: str = "", last_error: str = ""
    ) -> None:
        """刷新内存中的任务进度状态，供手机端实时轮询展示编发进展。"""
        self.current_job["running"] = running
        self.current_job["stage"] = stage
        if last_edition_id:
            self.current_job["last_edition_id"] = last_edition_id
        self.current_job["last_error"] = last_error
        self.current_job["updated_at"] = datetime.now(self.tz).isoformat()

    async def run_silent_collection(self) -> dict:
        """执行一次全信源静默采集巡检并返回统计结果。"""
        logger.info("启动后台全信源巡检采集...")
        stats = await self.collector.collect_all_enabled()
        pruned = self.store.prune_expired_raw_articles(self.settings.raw_retention_days)
        logger.info(
            "采集巡检完成：成功 %s/%s 个信源，新增入库 %s 篇，清理过期原文缓存 %s 篇",
            stats["succeeded_sources"],
            stats["total_sources"],
            stats["inserted_articles"],
            pruned,
        )
        return stats

    async def run_publish_job(
        self, edition_type: EditionType, collect_first: bool = True
    ) -> str:
        """执行完整的“截稿前补抓 → 主编分版成稿 → A4 PDF 落盘”作业并返回期刊 ID。"""
        if bool(self.current_job["running"]):
            raise RuntimeError("当前已有编发任务正在执行中，请稍候")

        filtered_from_collect = []
        try:
            if collect_first:
                self._update_status(True, "正在并发拉取国内外信源最新全文...")
                stats = await self.collector.collect_all_enabled()
                filtered_from_collect = stats.get("filtered_items", [])

            self._update_status(True, f"正在调用主编模型分版编撰并编译 A4 印刷版 PDF ({edition_type})...")
            edition = await self.pipeline.build_edition(
                edition_type=edition_type,
                pre_filtered_audit=filtered_from_collect,
            )
            self._update_status(False, "completed", last_edition_id=edition.id, last_error="")
            logger.info(
                "期刊《%s》(%s) 发刊完成：收录 %s 篇深度报道，共 %s 页 PDF",
                edition.title,
                edition.id,
                edition.story_count,
                edition.page_count,
            )
            return edition.id
        except Exception as exc:
            logger.exception("期刊编发任务异常失败")
            self._update_status(False, "failed", last_error=f"{type(exc).__name__}: {exc}")
            raise

    def start(self) -> None:
        """注册早报、晚报及每小时静默采集 Cron 规则并启动后台调度器。"""
        self.scheduler.add_job(
            self.run_silent_collection,
            trigger=IntervalTrigger(minutes=60, timezone=self.tz),
            id="hourly_collect",
            replace_existing=True,
            max_instances=1,
        )
        # 工作日 07:42 启动早报编撰（周一自动覆盖跨周末 62 小时），08:00 前准时就绪
        self.scheduler.add_job(
            self.run_publish_job,
            trigger=CronTrigger(day_of_week="mon-fri", hour=7, minute=42, timezone=self.tz),
            kwargs={"edition_type": "morning", "collect_first": True},
            id="morning_edition",
            replace_existing=True,
            max_instances=1,
        )
        # 工作日 17:42 启动晚报编撰，18:00 前准时就绪
        self.scheduler.add_job(
            self.run_publish_job,
            trigger=CronTrigger(day_of_week="mon-fri", hour=17, minute=42, timezone=self.tz),
            kwargs={"edition_type": "evening", "collect_first": True},
            id="evening_edition",
            replace_existing=True,
            max_instances=1,
        )
        self.scheduler.start()

    def shutdown(self) -> None:
        """优雅关闭后台定时调度器。"""
        if self.scheduler.running:
            self.scheduler.shutdown(wait=False)
