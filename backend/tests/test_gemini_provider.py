"""Unit & integration tests for GeminiLLMProvider, thinking_config, retry -> NEEDS_RETRY, and R/L explainer."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

import pytest
from google.genai import errors as genai_errors
from pydantic import BaseModel

from app.engines.gemini_provider import GeminiLLMProvider
from app.engines.llm_base import LLMRetryExhaustedError, MediaPart
from app.engines.objective_explainer import (
    ObjectiveExplanationEngine,
    WrongAnswerExplanation,
    WrongAnswerExplanationsResponse,
    WrongAnswerInput,
)
from app.engines.speaking_pipeline import SpeakingAnswerInput, SpeakingCriterionScore, SpeakingScoringPipeline
from app.engines.writing_pipeline import LLMProvider


class _DummySchema(BaseModel):
    label: str
    score: float


class _FakeAsyncModels:
    def __init__(self, responses: list[Any]) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    async def generate_content(self, *, model: str, contents: Any, config: Any) -> Any:
        self.calls.append({"model": model, "contents": contents, "config": config})
        nxt = self._responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


def _make_fake_client(responses: list[Any]) -> tuple[Any, _FakeAsyncModels]:
    models = _FakeAsyncModels(responses)
    client = SimpleNamespace(aio=SimpleNamespace(models=models))
    return client, models


def _fake_response(
    parsed: BaseModel,
    *,
    model_version: str = "gemini-3.8-flash-001",
    prompt_tokens: int = 120,
    candidates_tokens: int = 80,
    thoughts_tokens: int = 45,
) -> Any:
    return SimpleNamespace(
        parsed=parsed,
        text=parsed.model_dump_json(),
        model_version=model_version,
        usage_metadata=SimpleNamespace(
            prompt_token_count=prompt_tokens,
            candidates_token_count=candidates_tokens,
            thoughts_token_count=thoughts_tokens,
            total_token_count=prompt_tokens + candidates_tokens + thoughts_tokens,
        ),
    )


@pytest.mark.asyncio
async def test_gemini_structured_output_thinking_multimodal_and_token_usage() -> None:
    resp = _fake_response(_DummySchema(label="ok", score=7.5))
    client, models = _make_fake_client([resp])

    provider = GeminiLLMProvider(
        api_key="test-key",
        model="gemini-3.8-flash",
        client=client,
    )
    out = await provider.generate_json(
        system_prompt="Score strictly.",
        user_prompt="Candidate response.",
        schema=_DummySchema,
        thinking_budget=2048,
        media_parts=[MediaPart(data=b"RIFF....WAVE", mime_type="audio/wav", label="Part 1")],
    )

    assert isinstance(out, _DummySchema)
    assert out.score == 7.5
    assert len(models.calls) == 1

    call = models.calls[0]
    assert call["model"] == "gemini-3.8-flash"
    assert call["config"].response_mime_type == "application/json"
    assert call["config"].response_schema is _DummySchema
    assert call["config"].thinking_config.thinking_budget == 2048
    # Contents includes text prompt, audio label, and binary Part
    assert len(call["contents"]) == 3

    usage = provider.get_usage_stats()
    assert usage.actual_model_version == "gemini-3.8-flash-001"
    assert usage.prompt_token_count == 120
    assert usage.candidates_token_count == 80
    assert usage.thoughts_token_count == 45
    assert usage.total_token_count == 245
    assert usage.call_count == 1


@pytest.mark.asyncio
async def test_gemini_retries_429_and_503_then_succeeds() -> None:
    err_429 = genai_errors.APIError(429, {"error": {"message": "RESOURCE_EXHAUSTED"}})
    err_503 = genai_errors.APIError(503, {"error": {"message": "UNAVAILABLE"}})
    ok_resp = _fake_response(_DummySchema(label="recovered", score=6.5))
    client, models = _make_fake_client([err_429, err_503, ok_resp])

    provider = GeminiLLMProvider(
        api_key="test-key",
        model="gemini-3.8-flash",
        max_retries=3,
        retry_base_delay=0.05,
        client=client,
    )
    out = await provider.generate_json("sys", "usr", _DummySchema)
    assert out.label == "recovered"
    assert len(models.calls) == 3


@pytest.mark.asyncio
async def test_gemini_exhausted_retries_raises_retry_exhausted_error() -> None:
    err_429 = genai_errors.APIError(429, {"error": {"message": "RESOURCE_EXHAUSTED"}})
    client, models = _make_fake_client([err_429, err_429, err_429])

    provider = GeminiLLMProvider(
        api_key="test-key",
        model="gemini-3.8-flash",
        max_retries=2,
        retry_base_delay=0.05,
        client=client,
    )
    with pytest.raises(LLMRetryExhaustedError) as exc_info:
        await provider.generate_json("sys", "usr", _DummySchema)

    assert exc_info.value.status_code == 429
    assert exc_info.value.attempts == 3
    assert len(models.calls) == 3


@pytest.mark.asyncio
async def test_objective_explainer_uses_zero_thinking_and_grounds_quotes() -> None:
    passage = "Urban vertical farms reduce water usage by up to 95 percent compared to traditional agriculture."
    canned = WrongAnswerExplanationsResponse(
        explanations=[
            WrongAnswerExplanation(
                question_id="q1",
                error_category="paraphrase_missed",
                passage_quote="reduce water usage by up to 95 percent",
                explanation_vi="Đoạn văn nêu rõ giảm tới 95% lượng nước tiêu thụ.",
            ),
            WrongAnswerExplanation(
                question_id="q2",
                error_category="false_vs_not_given",
                passage_quote="This quote does not exist anywhere in the passage",
                explanation_vi="Không có thông tin này trong bài đọc.",
            ),
        ]
    )
    client, models = _make_fake_client([_fake_response(canned, thoughts_tokens=0)])
    provider = GeminiLLMProvider(api_key="test-key", model="gemini-3.8-flash", client=client)

    engine = ObjectiveExplanationEngine(provider=provider, thinking_budget=0)
    res = await engine.explain_wrong_answers(
        skill="reading",
        source_text=passage,
        wrong_items=[
            WrongAnswerInput(
                question_id="q1",
                question_number=1,
                question_type="fill_blank",
                prompt="Vertical farms cut water use by ___ percent.",
                user_answer="50",
                accepted_answers=["95"],
                failure_reason="mismatch",
            ),
            WrongAnswerInput(
                question_id="q2",
                question_number=2,
                question_type="tfng",
                prompt="Vertical farms are cheaper than soil farms.",
                user_answer="FALSE",
                accepted_answers=["NOT GIVEN"],
                failure_reason="mismatch",
            ),
        ],
    )

    assert models.calls[0]["config"].thinking_config.thinking_budget == 0
    assert res.explanations_by_qid["q1"].passage_quote == "reduce water usage by up to 95 percent"
    # Hallucinated quote stripped by grounding guardrail
    assert res.explanations_by_qid["q2"].passage_quote == ""
    assert res.dropped_hallucinated_quotes == 1


class _Always429Provider(LLMProvider):
    model_version = "gemini:gemini-3.8-flash"

    async def generate_json(self, system_prompt, user_prompt, schema, **kwargs):
        raise LLMRetryExhaustedError("Rate limit 429", status_code=429, attempts=4)


@pytest.mark.asyncio
async def test_writing_submit_transitions_to_needs_retry_on_rate_limit(api_client, auth_headers) -> None:
    tests_resp = await api_client.get("/api/v1/tests")
    writing_test = next(t for t in tests_resp.json() if t["skill"] == "writing")

    sess_resp = await api_client.post(
        "/api/v1/sessions",
        headers=auth_headers,
        json={"test_id": writing_test["id"], "user_id": "retry-tester"},
    )
    assert sess_resp.status_code == 201
    session_id = sess_resp.json()["id"]

    await api_client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        headers=auth_headers,
        json={"writing_task2_text": "Artificial intelligence is transforming modern workplaces significantly."},
    )

    with patch("app.routers.sessions._build_llm_provider", return_value=_Always429Provider()):
        sub_resp = await api_client.post(f"/api/v1/sessions/{session_id}/submit", headers=auth_headers)

    # Must NOT crash with 500; transitions cleanly to NEEDS_RETRY
    assert sub_resp.status_code == 200
    body = sub_resp.json()
    assert body["session"]["status"] == "NEEDS_RETRY"
    assert body["scoring_run"]["status"] == "NEEDS_RETRY"
    assert body["result"]["retryable"] is True
    assert body["result"]["status_code"] == 429
