"""Official Google Gemini API provider built on `google-genai` SDK.

Features:
    - Structured Outputs via `response_mime_type="application/json"` and direct
      Pydantic v2 `response_schema` enforcement (no free-text parsing).
    - Configurable `thinking_config` (`thinking_budget`) for deep rubric reasoning
      (Writing/Speaking) vs. fast low-latency explanations (Reading/Listening).
    - Multimodal audio support via `types.Part.from_bytes` for Speaking scoring.
    - Exponential backoff retry on `429 Resource Exhausted` and `503 Unavailable`,
      raising `LLMRetryExhaustedError` so the exam state machine transitions cleanly
      to `NEEDS_RETRY` without crashing the server.
    - Captures actual `model_version`, `processing_time_ms`, and token usage
      (`prompt_token_count`, `candidates_token_count`, `thoughts_token_count`).
"""

from __future__ import annotations

import asyncio
import logging
import random
import time
from typing import Any

from google import genai
from google.genai import errors as genai_errors
from google.genai import types
from pydantic import BaseModel

from .llm_base import (
    LLMProvider,
    LLMRetryExhaustedError,
    LLMUsageStats,
    MediaPart,
    ProviderTransientError,
)

logger = logging.getLogger(__name__)

_RETRYABLE_STATUS_CODES = {429, 503}


def _is_retryable_gemini_error(exc: Exception) -> tuple[bool, int | None]:
    """Return (is_retryable, status_code) for Gemini API errors."""
    if isinstance(exc, genai_errors.APIError):
        code = getattr(exc, "code", None)
        if code in _RETRYABLE_STATUS_CODES:
            return True, int(code)
        msg = str(exc).upper()
        if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
            return True, 429
        if "503" in msg or "UNAVAILABLE" in msg:
            return True, 503
        return False, int(code) if isinstance(code, int) else None

    msg = str(exc).upper()
    if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
        return True, 429
    if "503" in msg or "UNAVAILABLE" in msg:
        return True, 503
    return False, None


class GeminiLLMProvider(LLMProvider):
    """Official `google-genai` async provider with Structured Outputs, thinking_config & retry."""

    provider_name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-3.8-flash",
        *,
        default_thinking_budget: int | None = None,
        max_retries: int = 3,
        retry_base_delay: float = 1.0,
        client: Any | None = None,
    ) -> None:
        if not api_key and client is None:
            raise ValueError("GEMINI_API_KEY is required when using GeminiLLMProvider.")
        self.api_key = api_key
        self.model = model
        self.default_thinking_budget = default_thinking_budget
        self.max_retries = max(0, max_retries)
        self.retry_base_delay = max(0.05, retry_base_delay)
        self.model_version = f"gemini:{model}"
        self._client = client if client is not None else genai.Client(api_key=api_key, http_options=types.HttpOptions(retry_options=types.HttpRetryOptions(attempts=1)))
        self._usage = LLMUsageStats(
            provider="gemini",
            actual_provider="gemini",
            actual_model_version=self.model_version,
        )

    def get_usage_stats(self) -> LLMUsageStats:
        return self._usage.model_copy()

    def reset_usage_stats(self) -> None:
        self._usage = LLMUsageStats(
            provider="gemini",
            actual_provider="gemini",
            actual_model_version=self.model_version,
        )

    def _build_contents(
        self,
        user_prompt: str,
        media_parts: list[MediaPart] | None,
    ) -> list[Any]:
        parts: list[Any] = [user_prompt]
        if media_parts:
            for item in media_parts:
                if not item.data:
                    continue
                if item.label:
                    parts.append(f"[{item.label}]" if item.mime_type.startswith("image/") else f"[Audio attachment: {item.label}]")
                parts.append(
                    types.Part.from_bytes(
                        data=item.data,
                        mime_type=item.mime_type or "audio/wav",
                    )
                )
        return parts

    def _build_config(
        self,
        system_prompt: str,
        schema: type[BaseModel],
        *,
        thinking_budget: int | None,
        temperature: float,
    ) -> types.GenerateContentConfig:
        effective_budget = (
            thinking_budget if thinking_budget is not None else self.default_thinking_budget
        )
        config_kwargs: dict[str, Any] = {
            "system_instruction": system_prompt,
            "response_mime_type": "application/json",
            "response_schema": schema,
            "temperature": temperature,
        }
        if effective_budget is not None:
            config_kwargs["thinking_config"] = types.ThinkingConfig(
                thinking_budget=max(0, int(effective_budget))
            )
        return types.GenerateContentConfig(**config_kwargs)

    def _record_usage(self, response: Any, latency_ms: int) -> None:
        actual_model = getattr(response, "model_version", None)
        if actual_model:
            self.model_version = str(actual_model)
            self._usage.actual_model_version = str(actual_model)

        meta = getattr(response, "usage_metadata", None)
        prompt_tokens = int(getattr(meta, "prompt_token_count", 0) or 0) if meta else 0
        candidates_tokens = int(getattr(meta, "candidates_token_count", 0) or 0) if meta else 0
        thoughts_tokens = int(getattr(meta, "thoughts_token_count", 0) or 0) if meta else 0
        total_tokens = int(getattr(meta, "total_token_count", 0) or 0) if meta else (
            prompt_tokens + candidates_tokens + thoughts_tokens
        )

        self._usage.provider = "gemini"
        self._usage.actual_provider = "gemini"
        self._usage.cached_token_count += int(getattr(meta, "cached_content_token_count", 0) or 0)
        self._usage.prompt_token_count += prompt_tokens
        self._usage.candidates_token_count += candidates_tokens
        self._usage.thoughts_token_count += thoughts_tokens
        self._usage.total_token_count += total_tokens
        self._usage.call_count += 1
        self._usage.total_latency_ms += latency_ms

    def _parse_structured_response(
        self,
        response: Any,
        schema: type[BaseModel],
    ) -> BaseModel:
        parsed = getattr(response, "parsed", None)
        if isinstance(parsed, schema):
            return parsed
        if isinstance(parsed, BaseModel):
            return schema.model_validate(parsed.model_dump())
        if isinstance(parsed, dict):
            return schema.model_validate(parsed)

        raw_text = getattr(response, "text", None)
        if not raw_text:
            raise ValueError("Gemini API returned an empty structured response.")
        return schema.model_validate_json(raw_text)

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
        contents = self._build_contents(user_prompt, media_parts)
        config = self._build_config(
            system_prompt,
            schema,
            thinking_budget=thinking_budget,
            temperature=temperature,
        )

        total_attempts = self.max_retries + 1
        last_exc: Exception | None = None
        last_code: int | None = None

        for attempt in range(total_attempts):
            t0 = time.perf_counter()
            try:
                from app.production import reserve_call
                await reserve_call()
                response = await self._client.aio.models.generate_content(
                    model=self.model,
                    contents=contents,
                    config=config,
                )
                latency_ms = int((time.perf_counter() - t0) * 1000)
                self._record_usage(response, latency_ms)
                return self._parse_structured_response(response, schema)
            except Exception as exc:
                retryable, status_code = _is_retryable_gemini_error(exc)
                last_exc = exc
                last_code = status_code

                if not retryable:
                    raise

                if attempt < self.max_retries:
                    delay = self.retry_base_delay * (2**attempt) + random.uniform(0.0, 0.25)
                    logger.warning(
                        "Gemini transient error (status=%s, attempt=%d/%d). Retrying in %.2fs: %s",
                        status_code,
                        attempt + 1,
                        total_attempts,
                        delay,
                        exc,
                    )
                    await asyncio.sleep(delay)
                    continue

                raise ProviderTransientError(
                    f"Gemini API exhausted {total_attempts} attempts (last status={last_code}): {last_exc}",
                    status_code=last_code,
                    attempts=total_attempts,
                    provider="gemini",
                ) from exc

        raise ProviderTransientError(
            f"Gemini API exhausted {total_attempts} attempts: {last_exc}",
            status_code=last_code,
            attempts=total_attempts,
            provider="gemini",
        )
