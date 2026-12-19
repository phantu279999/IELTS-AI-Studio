"""Automatic Fallback LLM Provider across Groq, Gemini, and other configured providers.

Error-handling flow:
    1. Tries providers in `LLM_FALLBACK_ORDER` (e.g. `["groq", "gemini"]`).
    2. For each provider, retries transient errors (`429`, `503`, timeout) up to
       2 times with exponential backoff `1.5s -> 3.0s`.
    3. If a provider still fails transiently, logs a warning and immediately switches
       to the next provider in the chain.
    4. Records `fallback_used: bool`, `actual_provider`, `actual_model_version`,
       and aggregated token usage in `LLMUsageStats`.
    5. If ALL providers fail, raises `AllLLMProvidersUnavailableError` so the Exam
       Orchestrator transitions the session cleanly to `NEEDS_RETRY` without crashing.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from pydantic import BaseModel

from .llm_base import (
    AllLLMProvidersUnavailableError,
    LLMProvider,
    LLMRetryExhaustedError,
    LLMUsageStats,
    MediaPart,
    ProviderTransientError,
    invoke_llm_json,
)

logger = logging.getLogger(__name__)


def _is_transient_exception(exc: Exception) -> tuple[bool, int | None]:
    if isinstance(exc, (ProviderTransientError, LLMRetryExhaustedError)):
        return True, exc.status_code
    if isinstance(exc, (asyncio.TimeoutError, TimeoutError)):
        return True, 504
    code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if code in (429, 502, 503, 504):
        return True, int(code)
    msg = str(exc).upper()
    if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "RATE_LIMIT" in msg:
        return True, 429
    if "503" in msg or "UNAVAILABLE" in msg:
        return True, 503
    if "TIMEOUT" in msg or "TIMED OUT" in msg:
        return True, 504
    return False, None


class FallbackLLMProvider(LLMProvider):
    """Wraps an ordered list of `(name, LLMProvider)` with retry + automatic failover."""

    provider_name = "auto"

    def __init__(
        self,
        providers: list[tuple[str, LLMProvider]],
        *,
        retry_delays: tuple[float, ...] = (1.5, 3.0),
    ) -> None:
        if not providers:
            raise ValueError("FallbackLLMProvider requires at least one configured provider.")
        self.providers = providers
        self.retry_delays = retry_delays
        self._primary_name, primary_provider = providers[0]
        self.model_version = primary_provider.model_version
        self.prefer_batched_rubric = any(
            getattr(p, "prefer_batched_rubric", False) for _, p in providers
        )

        self._fallback_used: bool = False
        self._actual_provider: str = self._primary_name
        self._actual_model_version: str = primary_provider.model_version
        self._fallback_events: list[dict[str, Any]] = []

    def reset_usage_stats(self) -> None:
        self._fallback_used = False
        self._actual_provider = self._primary_name
        self._actual_model_version = self.providers[0][1].model_version
        self._fallback_events = []
        for _, prov in self.providers:
            prov.reset_usage_stats()

    def get_usage_stats(self) -> LLMUsageStats:
        prompt_tokens = 0
        candidates_tokens = 0
        thoughts_tokens = 0
        total_tokens = 0
        call_count = 0
        total_latency_ms = 0

        for _, prov in self.providers:
            st = prov.get_usage_stats()
            prompt_tokens += st.prompt_token_count
            candidates_tokens += st.candidates_token_count
            thoughts_tokens += st.thoughts_token_count
            total_tokens += st.total_token_count
            call_count += st.call_count
            total_latency_ms += st.total_latency_ms

        return LLMUsageStats(
            provider=self._primary_name,
            actual_provider=self._actual_provider,
            actual_model_version=self._actual_model_version,
            fallback_used=self._fallback_used,
            fallback_events=list(self._fallback_events),
            cached_token_count=sum(p.get_usage_stats().cached_token_count for _, p in self.providers),
            prompt_token_count=prompt_tokens,
            candidates_token_count=candidates_tokens,
            thoughts_token_count=thoughts_tokens,
            total_token_count=total_tokens,
            call_count=call_count,
            total_latency_ms=total_latency_ms,
        )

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
        errors_recorded: list[dict[str, Any]] = []
        total_attempts = 0
        last_status_code: int | None = None

        for idx, (name, provider) in enumerate(self.providers):
            max_retries = len(self.retry_delays)
            for attempt in range(max_retries + 1):
                total_attempts += 1
                try:
                    result = await invoke_llm_json(
                        provider,
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        schema=schema,
                        thinking_budget=thinking_budget,
                        media_parts=media_parts,
                        temperature=temperature,
                    )
                    if idx > 0:
                        self._fallback_used = True
                    self._actual_provider = name
                    prov_stats = provider.get_usage_stats()
                    self._actual_model_version = (
                        prov_stats.actual_model_version or provider.model_version
                    )
                    self.model_version = self._actual_model_version
                    return result
                except Exception as exc:
                    is_transient, status_code = _is_transient_exception(exc)
                    last_status_code = status_code

                    if not is_transient:
                        raise

                    if attempt < max_retries:
                        delay = self.retry_delays[attempt]
                        logger.warning(
                            "Provider '%s' transient error (status=%s, attempt=%d/%d). "
                            "Backing off %.1fs before retry: %s",
                            name,
                            status_code,
                            attempt + 1,
                            max_retries + 1,
                            delay,
                            exc,
                        )
                        await asyncio.sleep(delay)
                        continue

                    event = {
                        "failed_provider": name,
                        "status_code": status_code,
                        "attempts": max_retries + 1,
                        "error": str(exc),
                    }
                    errors_recorded.append(event)
                    self._fallback_events.append(event)

                    if idx < len(self.providers) - 1:
                        next_name = self.providers[idx + 1][0]
                        logger.warning(
                            "Provider '%s' failed after %d attempts (status=%s). "
                            "Falling back immediately to '%s'.",
                            name,
                            max_retries + 1,
                            status_code,
                            next_name,
                        )
                    break

        raise AllLLMProvidersUnavailableError(
            f"All configured LLM providers failed ({[e['failed_provider'] for e in errors_recorded]}).",
            errors=errors_recorded,
            status_code=last_status_code,
            attempts=total_attempts,
        )
