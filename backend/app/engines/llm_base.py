"""Shared LLM provider abstractions, multimodal payloads, usage telemetry, and retry errors."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
import inspect
from typing import Any

from pydantic import BaseModel, Field


class LLMRetryExhaustedError(RuntimeError):
    """Raised when transient LLM errors (e.g. 429 Resource Exhausted / 503) exhaust all retries."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        attempts: int = 0,
        provider: str = "",
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.attempts = attempts
        self.provider = provider


class ProviderTransientError(LLMRetryExhaustedError):
    """Standardized transient provider error (HTTP 429, 503, or timeout) caught by FallbackLLMProvider."""


class AllLLMProvidersUnavailableError(LLMRetryExhaustedError):
    """Raised when every configured LLM provider in the fallback chain failed transiently."""

    def __init__(
        self,
        message: str,
        *,
        errors: list[dict[str, Any]] | None = None,
        status_code: int | None = None,
        attempts: int = 0,
    ) -> None:
        super().__init__(message, status_code=status_code, attempts=attempts)
        self.errors = errors or []


@dataclass(frozen=True)
class MediaPart:
    """Binary media attachment (e.g. Speaking audio) passed to multimodal LLM providers."""

    data: bytes
    mime_type: str = "audio/wav"
    label: str | None = None


class LLMUsageStats(BaseModel):
    """Aggregated provider, fallback, token, and latency metadata from LLM responses."""

    provider: str = ""
    actual_provider: str = ""
    actual_model_version: str = ""
    fallback_used: bool = False
    fallback_events: list[dict[str, Any]] = Field(default_factory=list)
    prompt_token_count: int = 0
    cached_token_count: int = 0
    candidates_token_count: int = 0
    thoughts_token_count: int = 0
    total_token_count: int = 0
    call_count: int = 0
    total_latency_ms: int = 0


class LLMProvider(ABC):
    model_version: str
    provider_name: str = "custom"
    prefer_batched_rubric: bool = False

    @abstractmethod
    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema: type[BaseModel],
        *,
        thinking_budget: int | None = None,
        media_parts: list[MediaPart] | None = None,
        temperature: float = 0.2,
    ) -> BaseModel:
        """Generate a structured JSON response validated against the given Pydantic v2 schema."""

    def get_usage_stats(self) -> LLMUsageStats:
        """Return cumulative token and latency metadata for calls made on this provider instance."""
        return LLMUsageStats(
            provider=self.provider_name,
            actual_provider=self.provider_name,
            actual_model_version=self.model_version,
        )

    def reset_usage_stats(self) -> None:
        """Reset accumulated usage telemetry (useful when reusing a provider across scoring runs)."""
        return None


async def invoke_llm_json(
    provider: LLMProvider,
    system_prompt: str,
    user_prompt: str,
    schema: type[BaseModel],
    *,
    thinking_budget: int | None = None,
    media_parts: list[MediaPart] | None = None,
    temperature: float = 0.2,
) -> BaseModel:
    """Call `provider.generate_json(...)` passing optional kwargs only when supported."""
    sig = inspect.signature(provider.generate_json)
    params = sig.parameters
    has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params.values())
    extra: dict[str, Any] = {}
    if has_var_kw or "thinking_budget" in params:
        extra["thinking_budget"] = thinking_budget
    if has_var_kw or "media_parts" in params:
        extra["media_parts"] = media_parts
    if has_var_kw or "temperature" in params:
        extra["temperature"] = temperature
    return await provider.generate_json(system_prompt, user_prompt, schema, **extra)
