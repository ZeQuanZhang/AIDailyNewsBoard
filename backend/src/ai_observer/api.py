"""FastAPI REST 接口与 Bearer Token 鉴权路由模块。

为安卓私人报刊客户端提供以下能力：
1. 期刊查询：获取最新一期完整报纸、往期列表与全文检索、下载原版 A4 印刷级 PDF。
2. 信源管理：查看全量信源健康度、一键启用/停用信源、新增自定义 RSS/网页信源、手动触发巡检。
3. 模型热切换：随时在 Google Contemporary Models、OpenAI、Anthropic 之间切换初筛与主编模型。
4. 手动编发与实时进度查询。
"""

from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import logging
import secrets
import socket
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel

from ai_observer.config import AppSettings, RuntimeLLMSettings, load_settings
from ai_observer.models import (
    EditionSummary,
    EditionType,
    NewspaperEdition,
    SourceConfig,
    SourceCreateRequest,
    StorySearchHit,
)
from ai_observer.scheduler import PublishCoordinator
from ai_observer.sources_seed import build_default_sources
from ai_observer.storage import ObserverStore

bearer_scheme = HTTPBearer(auto_error=False)
logger = logging.getLogger("ai_observer.api")

INSECURE_PLACEHOLDER_TOKENS = {
    "",
    "change-me",
    "change-me-to-a-strong-random-token",
}
ALICLOUD_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")


def validate_public_source_url(raw_url: str) -> str:
    """校验用户自定义信源 URL 为公开互联网地址，阻断指向内网、回环及云厂商元数据端点的 SSRF 请求。"""
    cleaned = raw_url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(status_code=400, detail="信源链接必须为合法的 http:// 或 https:// 地址")
    host = parsed.hostname.lower()
    if host in {"localhost", "0.0.0.0"} or host.endswith((".local", ".internal", ".localhost")):
        raise HTTPException(status_code=400, detail="安全限制：禁止添加指向本机或内网域名的自定义信源")

    def _check_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> None:
        """拦截私有网段、回环网段、链路本地元数据（169.254/16）与运营商级内网元数据（100.64/10）。"""
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
            or (isinstance(ip_obj, ipaddress.IPv4Address) and ip_obj in ALICLOUD_CGNAT_NET)
        ):
            raise HTTPException(status_code=400, detail="安全限制：自定义信源禁止指向私有内网或云元数据地址")

    try:
        _check_ip(ipaddress.ip_address(host))
        return cleaned
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return cleaned
    for info in infos:
        addr_str = str(info[4][0]).split("%")[0]
        try:
            _check_ip(ipaddress.ip_address(addr_str))
        except ValueError:
            continue
    return cleaned


class TriggerPublishRequest(BaseModel):
    """手动触发立即编发早报或晚报的请求载荷。"""

    edition_type: EditionType = "morning"
    collect_first: bool = True


class SourceToggleRequest(BaseModel):
    """开启或停用单个新闻信源的请求载荷。"""

    enabled: bool


def create_app(
    settings: AppSettings | None = None, start_scheduler: bool = True
) -> FastAPI:
    """构建并配置带定时调度生命周期与鉴权保护的 FastAPI 应用实例。"""
    cfg = settings or load_settings()
    effective_token = cfg.app_api_token.strip()
    if effective_token in INSECURE_PLACEHOLDER_TOKENS:
        effective_token = secrets.token_urlsafe(24)
        logger.warning(
            "安全告警：检测到 APP_API_TOKEN 仍为模板默认值，已自动启用单次随机保护密钥；请在 .env 中配置固定强密钥"
        )
    data_dir, pdf_dir = cfg.ensure_dirs()
    store = ObserverStore(data_dir / "observer.db")
    store.seed_sources(build_default_sources())
    coordinator = PublishCoordinator(settings=cfg, store=store)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        """管理后台定时调度器的随服务启动与优雅停机。"""
        if start_scheduler:
            coordinator.start()
        try:
            yield
        finally:
            if start_scheduler:
                coordinator.shutdown()

    app = FastAPI(
        title="AI观察日报 私人情报服务",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    def verify_token(
        request: Request,
        creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
        token_q: str = Query(default="", alias="token"),
    ) -> None:
        """使用常量时间比较校验客户端 Bearer Token（PDF 下载端点兼容 URL 查询参数 token）。"""
        candidate = ""
        if creds and creds.credentials:
            candidate = creds.credentials.strip()
        elif token_q and request.url.path.endswith("/pdf"):
            candidate = token_q.strip()

        if not candidate or not secrets.compare_digest(candidate, effective_token):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="访问密钥无效或缺失",
            )

    @app.get("/api/health")
    async def health_check() -> dict:
        """公开健康探针接口，用于容器健康检查与部署升级脚本验收。"""
        return {
            "status": "ok",
            "timezone": cfg.app_timezone,
            "sources_total": len(store.list_sources()),
            "editions_total": len(store.list_editions(limit=1000)),
        }

    @app.get("/api/editions", response_model=list[EditionSummary], dependencies=[Depends(verify_token)])
    async def list_editions(
        limit: int = Query(default=60, ge=1, le=200),
        q: str = Query(default=""),
    ) -> list[EditionSummary]:
        """返回历史早晚报列表摘要，支持按模型名或公司名全文检索。"""
        return store.list_editions(limit=limit, query=q)

    @app.get("/api/editions/latest", response_model=NewspaperEdition | None, dependencies=[Depends(verify_token)])
    async def get_latest_edition() -> NewspaperEdition | None:
        """获取最新出刊的一期完整报纸数据，支持客户端首屏秒开与自动离线缓存。"""
        items = store.list_editions(limit=1)
        if not items:
            return None
        return store.get_edition(items[0].id)

    @app.get("/api/editions/{edition_id}", response_model=NewspaperEdition, dependencies=[Depends(verify_token)])
    async def get_edition_detail(edition_id: str) -> NewspaperEdition:
        """按期刊 ID 获取包含全量深度报道、内联 SVG 图表及过滤透明清单的完整数据。"""
        edition = store.get_edition(edition_id)
        if edition is None:
            raise HTTPException(status_code=404, detail="未找到指定期刊")
        return edition

    @app.get("/api/stories/search", response_model=list[StorySearchHit], dependencies=[Depends(verify_token)])
    async def search_stories(
        q: str = Query(..., min_length=1),
        limit: int = Query(default=30, ge=1, le=80),
    ) -> list[StorySearchHit]:
        """在全部往期报纸中按关键词检索具体报道并附带匹配首段摘要，供报库深度检索直达。"""
        terms = [part for part in q.strip().split() if part]
        return store.search_stories_across_editions(terms=terms, limit=limit)

    @app.get("/api/stories/timeline", response_model=list[StorySearchHit], dependencies=[Depends(verify_token)])
    async def get_story_timeline(
        terms: str = Query(..., min_length=1),
        exclude_edition: str = Query(default=""),
        exclude_story: str = Query(default=""),
        limit: int = Query(default=20, ge=1, le=50),
    ) -> list[StorySearchHit]:
        """按逗号分隔的实体或主题词精准串起同事件历史脉络（剔除大厂泛词正文噪声）。"""
        parsed_terms = [t.strip() for t in terms.split(",") if len(t.strip()) >= 2]
        return store.find_story_timeline(
            terms=parsed_terms,
            exclude_edition_id=exclude_edition,
            exclude_story_id=exclude_story,
            limit=limit,
        )

    @app.get("/api/editions/{edition_id}/pdf", dependencies=[Depends(verify_token)])
    async def download_edition_pdf(edition_id: str) -> FileResponse:
        """下载指定期刊的传统 A4 印刷级 PDF 原件。"""
        edition = store.get_edition(edition_id)
        if edition is None:
            raise HTTPException(status_code=404, detail="未找到指定期刊")
        target_pdf: Path = pdf_dir / edition.pdf_filename
        if not target_pdf.exists():
            raise HTTPException(status_code=404, detail="该期 PDF 文件尚未生成或已被清理")
        return FileResponse(
            path=str(target_pdf),
            media_type="application/pdf",
            filename=edition.pdf_filename,
        )

    @app.post("/api/editions/trigger", dependencies=[Depends(verify_token)])
    async def trigger_publish(req: TriggerPublishRequest) -> dict:
        """在后台异步启动一期早报或晚报的即时采集与编发作业。"""
        if bool(coordinator.current_job["running"]):
            raise HTTPException(status_code=409, detail="已有编发作业正在运行中")
        asyncio.create_task(
            coordinator.run_publish_job(
                edition_type=req.edition_type,
                collect_first=req.collect_first,
            )
        )
        return {"accepted": True, "edition_type": req.edition_type}

    @app.get("/api/jobs/status", dependencies=[Depends(verify_token)])
    async def get_job_status() -> dict:
        """查询后台编发或采集作业的实时运行状态与错误详情。"""
        return dict(coordinator.current_job)

    @app.get("/api/sources", response_model=list[SourceConfig], dependencies=[Depends(verify_token)])
    async def list_sources() -> list[SourceConfig]:
        """获取全部已注册的国内外新闻信源及其最近抓取健康状态。"""
        return store.list_sources()

    @app.post("/api/sources", response_model=SourceConfig, dependencies=[Depends(verify_token)])
    async def add_custom_source(req: SourceCreateRequest) -> SourceConfig:
        """由手机客户端新增一个自定义公开 RSS 或网页列表信源（含内网与云元数据 SSRF 阻断）。"""
        url_clean = validate_public_source_url(req.url)
        short_hash = hashlib.sha256(url_clean.encode("utf-8")).hexdigest()[:8]
        new_src = SourceConfig(
            id=f"custom-{short_hash}",
            name=req.name.strip(),
            category=req.category.strip() or "自定义信源",
            region=req.region,
            fetch_mode=req.fetch_mode,
            url=url_clean,
            authority_tier=2,
            use_proxy=req.use_proxy,
            is_ai_only=req.is_ai_only,
            enabled=True,
        )
        return store.upsert_source(new_src)

    @app.patch("/api/sources/{source_id}", response_model=SourceConfig, dependencies=[Depends(verify_token)])
    async def toggle_source(source_id: str, req: SourceToggleRequest) -> SourceConfig:
        """在客户端一键开启或停用指定新闻信源。"""
        existing = {s.id: s for s in store.list_sources()}.get(source_id)
        if existing is None:
            raise HTTPException(status_code=404, detail="未找到指定信源")
        existing.enabled = req.enabled
        return store.upsert_source(existing)

    @app.delete("/api/sources/{source_id}", dependencies=[Depends(verify_token)])
    async def remove_source(source_id: str) -> dict:
        """删除指定的信源配置项。"""
        if not store.delete_source(source_id):
            raise HTTPException(status_code=404, detail="未找到指定信源")
        return {"deleted": source_id}

    @app.post("/api/sources/collect", dependencies=[Depends(verify_token)])
    async def trigger_collect_now() -> dict:
        """立即执行一次全量已启用信源的巡检抓取并返回各源健康度统计。"""
        stats = await coordinator.run_silent_collection()
        return {
            "total_sources": stats["total_sources"],
            "succeeded_sources": stats["succeeded_sources"],
            "failed_sources": stats["failed_sources"],
            "inserted_articles": stats["inserted_articles"],
        }

    @app.get("/api/settings/llm", dependencies=[Depends(verify_token)])
    async def get_llm_settings() -> dict:
        """获取当前三槽位大模型配置及服务端环境变量中各厂商密钥的就绪状态（不回传明文密钥）。"""
        runtime = store.get_runtime_llm(cfg.default_runtime_llm())
        masked = runtime.model_copy(deep=True)
        if masked.extractor.api_key_override:
            masked.extractor.api_key_override = "***已设置独立密钥***"
        if masked.editor.api_key_override:
            masked.editor.api_key_override = "***已设置独立密钥***"
        return {
            "runtime": masked.model_dump(),
            "env_keys_configured": {
                "google": bool(cfg.gemini_api_key.strip()),
                "openai": bool(cfg.openai_api_key.strip()),
                "anthropic": bool(cfg.anthropic_api_key.strip()),
            },
        }

    @app.put("/api/settings/llm", response_model=RuntimeLLMSettings, dependencies=[Depends(verify_token)])
    async def update_llm_settings(new_cfg: RuntimeLLMSettings) -> RuntimeLLMSettings:
        """热更新三槽位大模型提供商、模型名称与思考力度（保留未修改的已存覆盖密钥）。"""
        old_cfg = store.get_runtime_llm(cfg.default_runtime_llm())
        if new_cfg.extractor.api_key_override == "***已设置独立密钥***":
            new_cfg.extractor.api_key_override = old_cfg.extractor.api_key_override
        if new_cfg.editor.api_key_override == "***已设置独立密钥***":
            new_cfg.editor.api_key_override = old_cfg.editor.api_key_override
        saved = store.save_runtime_llm(new_cfg)
        masked = saved.model_copy(deep=True)
        if masked.extractor.api_key_override:
            masked.extractor.api_key_override = "***已设置独立密钥***"
        if masked.editor.api_key_override:
            masked.editor.api_key_override = "***已设置独立密钥***"
        return masked

    return app
