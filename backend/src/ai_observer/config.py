"""全局配置与运行时动态模型设置管理模块。

通过 pydantic-settings 加载环境变量与 .env 文件，并提供可在运行期热更新的
三槽位大模型（初筛提纯 / 主编撰稿 / 向量嵌入）配置结构。
"""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

LLMProvider = Literal["google", "openai", "anthropic"]


class SlotModelConfig(BaseModel):
    """单个模型插槽的提供商、模型名与推理强度配置。"""

    provider: LLMProvider = "google"
    model: str = "gemini-helium"
    thinking_level: str = "medium"
    base_url: str = ""
    api_key_override: str = ""


class RuntimeLLMSettings(BaseModel):
    """支持在手机客户端随时热切换的三槽位大模型组合配置。"""

    extractor: SlotModelConfig = Field(
        default_factory=lambda: SlotModelConfig(
            provider="google",
            model="gemini-helium",
            thinking_level="low",
        )
    )
    editor: SlotModelConfig = Field(
        default_factory=lambda: SlotModelConfig(
            provider="google",
            model="gemini-4-neon",
            thinking_level="high",
        )
    )
    embedding_provider: Literal["none", "google", "openai"] = "google"
    embedding_model: str = "gemini-embedding-001"


class AppSettings(BaseSettings):
    """服务端静态基础配置，从环境变量或 .env 文件读取。"""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_api_token: str = "change-me-to-a-strong-random-token"
    app_host: str = "0.0.0.0"
    app_port: int = 8787
    app_timezone: str = "Asia/Shanghai"
    data_dir: Path = Path("./data")

    outbound_proxy_url: str = ""
    wewe_rss_base_url: str = ""
    enable_pdf_render: bool = True
    collector_user_agent: str = (
        "AIDailyNewsBoard/0.1 (+https://github.com/ZeQuanZhang/AIDailyNewsBoard; personal-rss-reader)"
    )
    respect_robots_txt: bool = True
    raw_retention_days: int = 14

    extractor_provider: LLMProvider = "google"
    extractor_model: str = "gemini-helium"
    extractor_thinking_level: str = "low"

    editor_provider: LLMProvider = "google"
    editor_model: str = "gemini-4-neon"
    editor_thinking_level: str = "high"

    embedding_provider: Literal["none", "google", "openai"] = "google"
    embedding_model: str = "gemini-embedding-001"

    gemini_api_key: str = ""
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    anthropic_api_key: str = ""
    anthropic_base_url: str = "https://api.anthropic.com"

    def ensure_dirs(self) -> tuple[Path, Path]:
        """确保数据根目录与 PDF 落盘目录存在并返回路径元组 (data_dir, pdf_dir)。"""
        base = self.data_dir.resolve()
        pdf_dir = base / "pdfs"
        base.mkdir(parents=True, exist_ok=True)
        pdf_dir.mkdir(parents=True, exist_ok=True)
        return base, pdf_dir

    def default_runtime_llm(self) -> RuntimeLLMSettings:
        """基于环境变量生成初始的三槽位模型配置对象。"""
        return RuntimeLLMSettings(
            extractor=SlotModelConfig(
                provider=self.extractor_provider,
                model=self.extractor_model,
                thinking_level=self.extractor_thinking_level,
            ),
            editor=SlotModelConfig(
                provider=self.editor_provider,
                model=self.editor_model,
                thinking_level=self.editor_thinking_level,
            ),
            embedding_provider=self.embedding_provider,
            embedding_model=self.embedding_model,
        )


def load_settings() -> AppSettings:
    """加载并返回全局静态环境配置实例。"""
    return AppSettings()
