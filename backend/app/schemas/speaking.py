from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.sessions import ExamSessionResponse, ScoringRunResponse


class SpeakingQuestionPublic(BaseModel):
    id: str
    part: Literal[1, 2, 3]
    order_index: int
    prompt_text: str
    cue_card_title: str | None = None
    cue_card_bullets: list[str] = Field(default_factory=list)
    prep_seconds: int = 0
    max_speaking_seconds: int = 45
    is_follow_up: bool = False


class SpeakingTestPublic(BaseModel):
    id: str
    exam_test_id: str
    title: str
    topic_theme: str
    instructions: str
    questions: list[SpeakingQuestionPublic] = Field(default_factory=list)


class SpeakingAnswerResponse(BaseModel):
    id: str
    session_id: str
    question_id: str
    part: Literal[1, 2, 3]
    audio_url: str
    mime_type: str = "audio/wav"
    started_at: datetime | None = None
    ended_at: datetime | None = None
    prep_duration_sec: float = 0.0
    speaking_duration_sec: float = 0.0
    replay_count: int = 0
    disconnect_events: list[dict[str, Any]] = Field(default_factory=list)


class SpeakingSessionDetailResponse(BaseModel):
    session: ExamSessionResponse
    speaking_test: SpeakingTestPublic
    answers: list[SpeakingAnswerResponse] = Field(default_factory=list)
    scoring_run: ScoringRunResponse | None = None
    result: dict[str, Any] | None = None
