"""Unit & integration tests for GroqLLMProvider, GroqSTTProvider, and FallbackLLMProvider."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

import pytest
from pydantic import BaseModel

from app.engines.fallback_provider import FallbackLLMProvider
from app.engines.groq_provider import GroqLLMProvider
from app.engines.llm_base import (
    AllLLMProvidersUnavailableError,
    LLMProvider,
    LLMUsageStats,
    ProviderTransientError,
)
from app.engines.speaking_pipeline import (
    SpeakingAnswerInput,
    SpeakingCriterionScore,
    SpeakingEvidenceItem,
    SpeakingScoringPipeline,
    _BatchedSpeakingRubric,
)
from app.engines.stt_provider import GroqSTTProvider
from app.engines.writing_pipeline import (
    CriterionIssue,
    CriterionScore,
    PromptRequirements,
    WritingScoringPipeline,
    _BatchedWritingTaskEvaluation,
)


class _SampleOut(BaseModel):
    verdict: str
    band: float


class _StubProvider(LLMProvider):
    def __init__(
        self,
        name: str,
        outcomes: list[Any],
        *,
        prefer_batched: bool = False,
    ) -> None:
        self.provider_name = name
        self.model_version = f"{name}:test-model"
        self.prefer_batched_rubric = prefer_batched
        self._outcomes = list(outcomes)
        self.calls: list[dict[str, Any]] = []
        self._usage = LLMUsageStats(
            provider=name,
            actual_provider=name,
            actual_model_version=self.model_version,
        )

    def get_usage_stats(self) -> LLMUsageStats:
        return self._usage.model_copy()

    def reset_usage_stats(self) -> None:
        self._usage = LLMUsageStats(
            provider=self.provider_name,
            actual_provider=self.provider_name,
            actual_model_version=self.model_version,
        )

    async def generate_json(self, system_prompt, user_prompt, schema, **kwargs):
        self.calls.append({"schema": schema, "kwargs": kwargs})
        item = self._outcomes.pop(0) if len(self._outcomes) > 1 else self._outcomes[0]
        if isinstance(item, Exception):
            raise item
        self._usage.call_count += 1
        self._usage.prompt_token_count += 100
        self._usage.candidates_token_count += 50
        self._usage.total_token_count += 150
        self._usage.total_latency_ms += 25
        return item


@pytest.mark.asyncio
async def test_fallback_on_primary_503_succeeds_with_secondary() -> None:
    """Scenario 1: Primary returns 503 -> retries twice -> automatically falls back and succeeds."""
    primary = _StubProvider(
        "groq",
        [ProviderTransientError("503 Service Unavailable", status_code=503, attempts=1, provider="groq")],
    )
    secondary = _StubProvider("gemini", [_SampleOut(verdict="ok", band=7.0)])

    fb = FallbackLLMProvider(
        [("groq", primary), ("gemini", secondary)],
        retry_delays=(0.01, 0.01),
    )
    res = await fb.generate_json("sys", "usr", _SampleOut)

    assert isinstance(res, _SampleOut)
    assert res.band == 7.0
    # 1 initial + 2 retries on primary before switching
    assert len(primary.calls) == 3
    assert len(secondary.calls) == 1

    stats = fb.get_usage_stats()
    assert stats.fallback_used is True
    assert stats.actual_provider == "gemini"
    assert stats.actual_model_version == "gemini:test-model"
    assert stats.fallback_events[0]["status_code"] == 503


@pytest.mark.asyncio
async def test_fallback_on_primary_429_records_fallback_used_true() -> None:
    """Scenario 2: Primary returns 429 -> automatically falls back to secondary & sets fallback_used=True."""
    primary = _StubProvider(
        "groq",
        [ProviderTransientError("429 Rate Limit", status_code=429, attempts=1, provider="groq")],
    )
    secondary = _StubProvider("gemini", [_SampleOut(verdict="fallback_ok", band=6.5)])

    fb = FallbackLLMProvider(
        [("groq", primary), ("gemini", secondary)],
        retry_delays=(0.01, 0.01),
    )
    res = await fb.generate_json("sys", "usr", _SampleOut)

    assert res.verdict == "fallback_ok"
    stats = fb.get_usage_stats()
    assert stats.fallback_used is True
    assert stats.actual_provider == "gemini"
    assert stats.fallback_events[0]["failed_provider"] == "groq"
    assert stats.fallback_events[0]["status_code"] == 429


@pytest.mark.asyncio
async def test_all_providers_fail_503_429_transitions_session_to_needs_retry(api_client, auth_headers) -> None:
    """Scenario 3: Both providers fail with 503/429 -> raises AllLLMProvidersUnavailableError -> NEEDS_RETRY."""
    groq_down = _StubProvider(
        "groq",
        [ProviderTransientError("429 Rate Limit", status_code=429, attempts=1, provider="groq")],
        prefer_batched=True,
    )
    gemini_down = _StubProvider(
        "gemini",
        [ProviderTransientError("503 Unavailable", status_code=503, attempts=1, provider="gemini")],
    )
    fb = FallbackLLMProvider(
        [("groq", groq_down), ("gemini", gemini_down)],
        retry_delays=(0.01, 0.01),
    )

    with pytest.raises(AllLLMProvidersUnavailableError) as exc_info:
        await fb.generate_json("sys", "usr", _SampleOut)
    assert len(exc_info.value.errors) == 2

    # End-to-end API verification: must NOT crash 500, transitions cleanly to NEEDS_RETRY
    tests_resp = await api_client.get("/api/v1/tests")
    writing_test = next(t for t in tests_resp.json() if t["skill"] == "writing")
    sess_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": writing_test["id"], "user_id": "fallback-tester"},
    )
    session_id = sess_resp.json()["id"]
    await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"writing_task2_text": "Public transport investment reduces urban traffic congestion."},
    )

    fb2 = FallbackLLMProvider(
        [("groq", groq_down), ("gemini", gemini_down)],
        retry_delays=(0.01, 0.01),
    )
    with patch("app.routers.sessions._build_llm_provider", return_value=fb2):
        sub_resp = await api_client.post(f"/api/v1/sessions/{session_id}/submit", headers=auth_headers)

    assert sub_resp.status_code == 200
    body = sub_resp.json()
    assert body["session"]["status"] == "NEEDS_RETRY"
    assert body["scoring_run"]["status"] == "NEEDS_RETRY"
    assert body["result"]["retryable"] is True


@pytest.mark.asyncio
async def test_groq_llm_provider_batched_writing_single_request() -> None:
    """GroqLLMProvider uses a single batched request for all 4 Writing criteria (8,000 TPM friendly)."""
    essay = "Artificial intelligence is very good for productivity in modern offices."
    batched_payload = _BatchedWritingTaskEvaluation(
        prompt_requirements=PromptRequirements(
            task_number=2,
            prompt_type="opinion",
            required_elements=["thesis", "supporting arguments"],
            min_words=250,
            expected_register="academic",
        ),
        criteria=[
            CriterionScore(
                criterion="task_achievement",
                band=6.5,
                summary_vi="Đáp ứng yêu cầu đề.",
                strengths=["Rõ quan điểm"],
                weaknesses=["Cần mở rộng ví dụ"],
                issues=[],
            ),
            CriterionScore(
                criterion="coherence_cohesion",
                band=6.5,
                summary_vi="Mạch lạc.",
                strengths=["Liên kết ổn"],
                weaknesses=["Cần thêm từ nối"],
                issues=[],
            ),
            CriterionScore(
                criterion="lexical_resource",
                band=6.0,
                summary_vi="Từ vựng cơ bản.",
                strengths=["Đúng chủ đề"],
                weaknesses=["Dùng từ chưa trang trọng"],
                issues=[
                    CriterionIssue(
                        criterion="lexical_resource",
                        start_offset=25,
                        end_offset=34,
                        original="very good",
                        replacement="highly beneficial",
                        explanation_vi="Thay bằng từ học thuật hơn.",
                        category="register",
                        severity="minor",
                    )
                ],
            ),
            CriterionScore(
                criterion="grammatical_range_accuracy",
                band=7.0,
                summary_vi="Ngữ pháp chính xác.",
                strengths=["Ít lỗi ngữ pháp"],
                weaknesses=["Chưa đa dạng câu phức"],
                issues=[],
            ),
        ],
        minimal_revision="Artificial intelligence is highly beneficial for productivity in modern offices.",
        upgraded_revision="Artificial intelligence substantially enhances operational productivity in modern workplaces.",
    )

    calls: list[dict[str, Any]] = []

    class _FakeCompletions:
        async def create(self, **kwargs):
            calls.append(kwargs)
            return SimpleNamespace(
                model="openai/gpt-oss-120b",
                choices=[SimpleNamespace(message=SimpleNamespace(content=batched_payload.model_dump_json()))],
                usage=SimpleNamespace(prompt_tokens=420, completion_tokens=310, total_tokens=730),
            )

    fake_client = SimpleNamespace(chat=SimpleNamespace(completions=_FakeCompletions()))
    groq = GroqLLMProvider(api_key="test-key", model="openai/gpt-oss-120b", client=fake_client)

    pipeline = WritingScoringPipeline(provider=groq)
    out = await pipeline.score_submission(task2_prompt="Discuss AI.", task2_essay=essay)

    # Only 1 batched request sent instead of 6!
    assert len(calls) == 1
    assert calls[0]["response_format"]["type"] == "json_schema"
    assert out.model_version == "groq:openai/gpt-oss-120b"
    assert out.evidence["actual_provider"] == "groq"
    assert out.evidence["fallback_used"] is False
    assert out.evidence["token_usage"]["prompt_token_count"] == 420
    assert out.evidence["token_usage"]["candidates_token_count"] == 310


@pytest.mark.asyncio
async def test_groq_stt_and_two_step_speaking_pipeline() -> None:
    """GroqSTTProvider maps whisper-large-v3-turbo word timestamps & Speaking uses 2-step batched rubric."""
    stt_calls: list[dict[str, Any]] = []

    class _FakeTranscriptions:
        async def create(self, **kwargs):
            stt_calls.append(kwargs)
            return SimpleNamespace(
                text="I usually practice speaking every morning for twenty minutes.",
                duration=4.2,
                segments=[SimpleNamespace(avg_logprob=-0.12)],
                words=[
                    SimpleNamespace(word="I", start=0.0, end=0.2),
                    SimpleNamespace(word="usually", start=0.25, end=0.65),
                    SimpleNamespace(word="practice", start=0.70, end=1.20),
                    SimpleNamespace(word="speaking", start=1.25, end=1.80),
                    SimpleNamespace(word="every", start=2.40, end=2.70),
                    SimpleNamespace(word="morning", start=2.75, end=3.20),
                    SimpleNamespace(word="for", start=3.25, end=3.45),
                    SimpleNamespace(word="twenty", start=3.50, end=3.85),
                    SimpleNamespace(word="minutes.", start=3.90, end=4.20),
                ],
            )

    fake_stt_client = SimpleNamespace(audio=SimpleNamespace(transcriptions=_FakeTranscriptions()))
    groq_stt = GroqSTTProvider(api_key="test-key", model="whisper-large-v3-turbo", client=fake_stt_client)

    stt_res = await groq_stt.transcribe(b"RIFF....WAVE", mime_type="audio/wav")
    assert stt_calls[0]["model"] == "whisper-large-v3-turbo"
    assert stt_calls[0]["response_format"] == "verbose_json"
    assert stt_calls[0]["timestamp_granularities"] == ["word"]
    assert len(stt_res.words) == 9
    assert stt_res.words[1].word == "usually"
    assert stt_res.words[1].start_ms == 250
    assert stt_res.words[1].end_ms == 650

    batched_speaking = _BatchedSpeakingRubric(
        criteria=[
            SpeakingCriterionScore(
                criterion=crit,
                band=7.0,
                status="scored",
                confidence=0.9,
                summary_vi="Tốt",
                strengths=["Rõ ràng"],
                weaknesses=["Cần tự nhiên hơn"],
                evidence=[
                    SpeakingEvidenceItem(
                        answer_id="ans-1",
                        text="practice speaking every morning",
                        start_ms=700,
                        end_ms=3200,
                        label="strength",
                        criterion=crit,
                        explanation_vi="Diễn đạt tự nhiên.",
                    )
                ],
            )
            for crit in (
                "fluency_coherence",
                "lexical_resource",
                "grammatical_range_accuracy",
                "pronunciation",
            )
        ]
    )
    stub_groq = _StubProvider("groq", [batched_speaking], prefer_batched=True)

    pipeline = SpeakingScoringPipeline(
        llm_provider=stub_groq,
        stt_provider=groq_stt,
    )
    out = await pipeline.run(
        [
            SpeakingAnswerInput(
                answer_id="ans-1",
                question_id="q-1",
                part=1,
                prompt_text="How do you practice English?",
                audio_bytes=b"OggS" + b"\x00" * 600,
                mime_type="audio/ogg",
            )
        ]
    )

    # Strictly 1 batched text+metrics call, NO raw audio attached (2-step Groq flow)
    assert len(stub_groq.calls) == 1
    assert stub_groq.calls[0]["kwargs"].get("media_parts") is None
    assert out.overall_band == 7.0
    assert out.evidence["actual_provider"] == "groq"
    assert out.evidence["fallback_used"] is False
