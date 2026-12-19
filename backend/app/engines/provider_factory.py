"""Centralized LLM & STT provider factory honoring `LLM_PROVIDER` and `LLM_FALLBACK_ORDER`."""

from __future__ import annotations

from app.config import Settings

from .fallback_provider import FallbackLLMProvider
from .gemini_provider import GeminiLLMProvider
from .groq_provider import GroqLLMProvider
from .llm_base import LLMProvider
from .stt_provider import (
    DeepgramSTTProvider,
    GroqSTTProvider,
    MockSTTProvider,
    STTProvider,
    WhisperSTTProvider,
)
from .writing_pipeline import MockLLMProvider, OpenAIProvider


def _instantiate_single_llm(name: str, cfg: Settings, *, inner_max_retries: int | None = None) -> LLMProvider | None:
    key = name.strip().lower()
    if key == "groq" and cfg.groq_api_key:
        return GroqLLMProvider(
            api_key=cfg.groq_api_key,
            model=cfg.groq_model,
        )
    if key == "gemini" and cfg.gemini_api_key:
        return GeminiLLMProvider(
            api_key=cfg.gemini_api_key,
            model=cfg.gemini_model,
            max_retries=cfg.gemini_max_retries if inner_max_retries is None else inner_max_retries,
            retry_base_delay=cfg.gemini_retry_base_delay,
        )
    if key == "openai" and cfg.openai_api_key:
        return OpenAIProvider(
            api_key=cfg.openai_api_key,
            model=cfg.openai_model,
        )
    if key == "mock":
        return MockLLMProvider()
    return None


def build_llm_provider(cfg: Settings) -> LLMProvider:
    """Build the configured LLM provider (`auto`, `groq`, `gemini`, `openai`, or `mock`)."""
    mode = (cfg.llm_provider or "mock").strip().lower()

    if mode == "auto":
        order = [p.strip().lower() for p in cfg.llm_fallback_order.split(",") if p.strip()]
        chain: list[tuple[str, LLMProvider]] = []
        for name in order:
            if name == "mock":
                continue
            # When wrapped in FallbackLLMProvider, inner providers use max_retries=0
            # so FallbackLLMProvider controls the 1.5s -> 3.0s backoff and immediate failover.
            prov = _instantiate_single_llm(name, cfg, inner_max_retries=0)
            if prov is not None:
                chain.append((name, prov))
        if len(chain) >= 2:
            return FallbackLLMProvider(chain)
        if len(chain) == 1:
            return FallbackLLMProvider(chain)
        return MockLLMProvider()

    prov = _instantiate_single_llm(mode, cfg)
    return prov if prov is not None else MockLLMProvider()


def build_stt_provider(cfg: Settings) -> STTProvider:
    """Build the configured STT provider (`groq`, `whisper`, `deepgram`, or `mock`)."""
    mode = (cfg.stt_provider or "mock").strip().lower()
    if mode == "groq" and cfg.groq_api_key:
        return GroqSTTProvider(
            api_key=cfg.groq_api_key,
            model=cfg.groq_stt_model,
        )
    if mode == "whisper" and cfg.openai_api_key:
        return WhisperSTTProvider(api_key=cfg.openai_api_key)
    if mode == "deepgram" and cfg.deepgram_api_key:
        return DeepgramSTTProvider(api_key=cfg.deepgram_api_key)
    return MockSTTProvider()


def build_vision_provider(cfg: Settings) -> LLMProvider | None:
    """Use only configured providers. Simulation must never spend API credits."""
    if cfg.llm_provider == "mock" or cfg.vision_provider == "off":
        return None
    provider = cfg.vision_provider if cfg.vision_provider != "auto" else cfg.llm_provider
    names = cfg.llm_fallback_order.split(",") if provider == "auto" else [provider]
    for raw in names:
        name = raw.strip().lower()
        if name == "gemini" and cfg.gemini_api_key:
            return GeminiLLMProvider(cfg.gemini_api_key, cfg.vision_model or cfg.gemini_model,
                                     max_retries=cfg.gemini_max_retries)
        if name == "openai" and cfg.openai_api_key:
            return OpenAIProvider(cfg.openai_api_key, cfg.vision_model or cfg.openai_model)
        if name == "groq" and cfg.groq_api_key:
            return OpenAIProvider(cfg.groq_api_key, cfg.vision_model or "qwen/qwen3.8-27b",
                                  base_url="https://api.groq.com/openai/v1", provider_name="groq")
    return None
