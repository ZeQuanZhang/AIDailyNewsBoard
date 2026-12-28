"""服务端进程启动入口与本地命令行管理工具模块。

支持三种运行子命令：
1. serve（默认）：启动带 APScheduler 定时早晚报调度的 FastAPI 后端服务。
2. collect：执行一次全量已启用信源的抓取入库并打印统计摘要。
3. publish --type morning|evening：立即执行一期早报或晚报的采集、编撰与 A4 PDF 编译落盘。
"""

from __future__ import annotations

import argparse
import asyncio
import logging

import uvicorn

from ai_observer.api import create_app
from ai_observer.config import load_settings
from ai_observer.scheduler import PublishCoordinator
from ai_observer.sources_seed import build_default_sources
from ai_observer.storage import ObserverStore


def configure_logging() -> None:
    """初始化标准控制台日志格式与级别。"""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )


def build_arg_parser() -> argparse.ArgumentParser:
    """构建命令行参数解析器。"""
    parser = argparse.ArgumentParser(description="AI观察日报 后端与编发命令行入口")
    sub = parser.add_subparsers(dest="command")

    sub.add_parser("serve", help="启动 HTTP API 服务与早晚报定时调度器")
    sub.add_parser("collect", help="立即执行一次全信源采集入库")

    pub = sub.add_parser("publish", help="立即编发一期早报或晚报并生成 A4 PDF")
    pub.add_argument(
        "--type",
        choices=["morning", "evening"],
        default="morning",
        help="刊期类型：morning（早报）或 evening（晚报）",
    )
    pub.add_argument(
        "--skip-collect",
        action="store_true",
        help="跳过发刊前补抓，直接使用数据库现有文章编发",
    )
    return parser


async def _run_cli_async(cmd: str, edition_type: str = "morning", skip_collect: bool = False) -> None:
    """在异步事件循环中运行单次采集或单次发刊命令。"""
    cfg = load_settings()
    data_dir, pdf_dir = cfg.ensure_dirs()
    store = ObserverStore(data_dir / "observer.db")
    store.seed_sources(build_default_sources())
    coord = PublishCoordinator(settings=cfg, store=store)

    if cmd == "collect":
        stats = await coord.run_silent_collection()
        print(f"采集完成：{stats['succeeded_sources']}/{stats['total_sources']} 成功，新增 {stats['inserted_articles']} 篇")
        return

    edition_id = await coord.run_publish_job(
        edition_type="morning" if edition_type == "morning" else "evening",
        collect_first=not skip_collect,
    )
    ed = store.get_edition(edition_id)
    if ed is not None:
        print(
            f"发刊成功：《{ed.title}》({ed.issue_date}) | 覆盖：{ed.window_label} | "
            f"收录 {ed.story_count} 条事件 | 共 {ed.page_count} 页 | PDF: {pdf_dir / ed.pdf_filename}"
        )


def cli_entry() -> None:
    """命令行脚本总入口。"""
    configure_logging()
    args = build_arg_parser().parse_args()
    cmd = args.command or "serve"

    if cmd == "serve":
        cfg = load_settings()
        app = create_app(settings=cfg, start_scheduler=True)
        uvicorn.run(app, host=cfg.app_host, port=cfg.app_port)
        return

    asyncio.run(
        _run_cli_async(
            cmd=cmd,
            edition_type=getattr(args, "type", "morning"),
            skip_collect=getattr(args, "skip_collect", False),
        )
    )


if __name__ == "__main__":
    cli_entry()
