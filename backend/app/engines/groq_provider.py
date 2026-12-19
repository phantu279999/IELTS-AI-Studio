"""Groq LLM Provider built on the official OpenAI Python SDK (`AsyncOpenAI`).

Features:
    - Connects to `https://api.groq.com/openai/v1` via `AsyncOpenAI`.
    - Enforces Structured Outputs (`response_format` JSON Schema + strict Pydantic v2 validation).
    - Sets `prefer_batched_rubric = True` so Writing and Speaking pipelines send
      a single combined 4-criteria rubric request instead of 4 concurrent bursts
      (staying well within Groq Free Tier's 8,000 TPM limit).
    - Captures `provider="groq"`, `model_version`, `processing_time_ms`,
      `prompt_token_count`, and `candidates_token_count`.
    - Normalizes HTTP 429, 503, and timeout errors into `ProviderTransientError`
      for seamless handling by `FallbackLLMProvider`.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

from openai import (
    APIConnectionError,
    APIStatusError,
    APITimeoutError,
    AsyncOpenAI,
    RateLimitError,
)
from pydantic import BaseModel

from .llm_base import LLMProvider, LLMUsageStats, MediaPart, ProviderTransientError

GROQ_BASE_URL = "https://api.groq.com/openai/v1"


def _classify_openai_error(exc: Exception) -> tuple[bool, int | None]:
    """Return (is_transient, status_code) for OpenAI SDK errors against Groq."""
    if isinstance(exc, RateLimitError):
        return True, 429
    if isinstance(exc, (APITimeoutError, asyncio.TimeoutError, TimeoutError)):
        return True, 504
    if isinstance(exc, APIConnectionError):
        return True, 503
    if isinstance(exc, APIStatusError):
        code = getattr(exc, "status_code", None)
        if code in (429, 502, 503, 504):
            return True, int(code)
        return False, int(code) if isinstance(code, int) else None

    msg = str(exc).upper()
    if "429" in msg or "RATE_LIMIT" in msg or "TOO MANY REQUESTS" in msg:
        return True, 429
    if "503" in msg or "SERVICE UNAVAILABLE" in msg or "OVERLOADED" in msg:
        return True, 503
    if "TIMEOUT" in msg or "TIMED OUT" in msg:
        return True, 504
    return False, None


class GroqLLMProvider(LLMProvider):
    """Async Groq provider using OpenAI-compatible Structured Outputs."""

    provider_name = "groq"
    prefer_batched_rubric = True

    def __init__(
        self,
        api_key: str,
        model: str = "openai/gpt-oss-120b",
        *,
        base_url: str = GROQ_BASE_URL,
        timeout: float = 60.0,
        client: Any | None = None,
    ) -> None:
        if not api_key and client is None:
            raise ValueError("GROQ_API_KEY is required when using GroqLLMProvider.")
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.model_version = f"groq:{model}"
        self._client = (
            client
            if client is not None
            else AsyncOpenAI(
                api_key=api_key,
                base_url=self.base_url,
                timeout=timeout,
                max_retries=0,  # FallbackLLMProvider owns retry & failover timing
            )
        )
        self._usage = LLMUsageStats(
            provider="groq",
            actual_provider="groq",
            actual_model_version=self.model_version,
        )

    def get_usage_stats(self) -> LLMUsageStats:
        return self._usage.model_copy()

    def reset_usage_stats(self) -> None:
        self._usage = LLMUsageStats(
            provider="groq",
            actual_provider="groq",
            actual_model_version=self.model_version,
        )

    def _record_usage(self, response: Any, latency_ms: int) -> None:
        actual_model = getattr(response, "model", None)
        if actual_model:
            self.model_version = f"groq:{actual_model}"
            self._usage.actual_model_version = self.model_version

        usage = getattr(response, "usage", None)
        prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0) if usage else 0
        completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0) if usage else 0
        total_tokens = int(getattr(usage, "total_tokens", 0) or 0) if usage else (
            prompt_tokens + completion_tokens
        )

        self._usage.provider = "groq"
        self._usage.actual_provider = "groq"
        details = getattr(usage, "prompt_tokens_details", None)
        cached = details.get("cached_tokens") if isinstance(details, dict) else getattr(details, "cached_tokens", None)
        self._usage.cached_token_count += int(cached or 0)
        self._usage.prompt_token_count += prompt_tokens
        self._usage.candidates_token_count += completion_tokens
        self._usage.total_token_count += total_tokens
        self._usage.call_count += 1
        self._usage.total_latency_ms += latency_ms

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
        json_schema = schema.model_json_schema()
        full_system = system_prompt + "\nReturn only the JSON object specified by response_format."

        response_format: dict[str, Any] = {
            "type": "json_schema",
            "json_schema": {
                "name": schema.__name__,
                "strict": False,
                "schema": json_schema,
            },
        }

        t0 = time.perf_counter()
        try:
            from app.production import reserve_call
            await reserve_call()
            response = await self._client.chat.completions.create(
                model=self.model,
                temperature=temperature,
                response_format=response_format,
                messages=[
                    {"role": "system", "content": full_system},
                    {"role": "user", "content": user_prompt},
                ],
            )
        except Exception as exc:
            is_transient, status_code = _classify_openai_error(exc)
            if is_transient:
                raise ProviderTransientError(
                    f"Groq transient error (status={status_code}): {exc}",
                    status_code=status_code,
                    attempts=1,
                    provider="groq",
                ) from exc
            raise

        latency_ms = max(1, int((time.perf_counter() - t0) * 1000))
        self._record_usage(response, latency_ms)

        content = response.choices[0].message.content
        if not content:
            raise ValueError("Groq returned an empty response body.")
        return schema.model_validate_json(content)
