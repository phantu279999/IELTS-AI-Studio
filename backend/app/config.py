from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(_REPO_ROOT / ".env", _BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AI IELTS Mock Test Room & Vocabulary Hub"
    api_v1_prefix: str = "/api/v1"
    production: bool = False
    ai_daily_calls: int = 0
    auth_per_minute: int = 15
    api_per_minute: int = 600
    debug: bool = False

    database_url: str = "postgresql+asyncpg://ielts:ielts@postgres:5432/ielts_db"
    redis_url: str = "redis://redis:6379/0"

    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000", "*"]

    tts_cache_dir: str = "./storage/tts"
    llm_provider: Literal["auto", "groq", "gemini", "openai", "mock"] = "mock"
    llm_fallback_order: str = "groq,gemini"
    vision_provider: Literal["auto", "openai", "gemini", "groq", "off"] = "auto"
    vision_model: str = ""
    groq_api_key: str | None = None
    groq_model: str = "openai/gpt-oss-120b"
    groq_stt_model: str = "whisper-large-v3-turbo"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.8-flash"
    gemini_thinking_budget_rubric: int = 2048
    gemini_thinking_budget_explanation: int = 0
    gemini_max_retries: int = 3
    gemini_retry_base_delay: float = 1.0

    # Background Retry Worker (NEEDS_RETRY auto-recovery)
    enable_retry_worker: bool = True
    retry_poll_interval_seconds: int = 30
    retry_delay_seconds: int = 120
    max_scoring_retries: int = 3

    rubric_version: str = "ielts-writing-v2"
    prompt_version: str = "writing-prompt-v2"

    # Phase 2: Speaking & Audio Storage
    audio_storage_backend: str = "local"
    audio_storage_dir: str = "./storage/audio"
    stt_provider: str = "mock"
    pronunciation_provider: str = "mock"
    deepgram_api_key: str | None = None
    azure_speech_key: str | None = None
    azure_speech_region: str = "eastus"
    asr_confidence_threshold: float = 0.75
    speaking_rubric_version: str = "ielts-speaking-v1"
    speaking_prompt_version: str = "speaking-prompt-v1"
    s3_bucket_name: str = ""
    s3_region: str = "us-east-1"
    s3_endpoint_url: str | None = None

    # Phase 4: Auth & Django-style RBAC
    jwt_secret_key: str = "dev-super-secret-change-in-production-32bytes"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    default_admin_email: str = "admin@ielts.local"
    default_admin_username: str = "admin"
    default_admin_password: str = "Admin123456!"


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
