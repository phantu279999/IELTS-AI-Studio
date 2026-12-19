from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.schemas.tests import ExamTestDetail


class StateHistoryEntry(BaseModel):
    state: str
    from_state: str
    to_state: str
    timestamp: str
    note: str | None = None


class CreateSessionRequest(BaseModel):
    test_id: str
    user_id: str = "demo-user"
    auto_start: bool = True
    mode: Literal["exam","practice","learn"] = "exam"


class SaveAnswersRequest(BaseModel):
    answers: dict[str, str] | None = None
    writing_task1_text: str | None = None
    writing_task2_text: str | None = None


class ExamSessionResponse(BaseModel):
    deadline: datetime | None = None
    server_now: datetime | None = None
    mode: str = "practice"
    id: str
    test_id: str
    user_id: str | None = None
    skill: Literal["reading", "listening", "writing", "speaking"]
    test_format: Literal["academic", "general_training"] = "academic"
    status: str
    is_locked: bool
    started_at: datetime | None = None
    submitted_at: datetime | None = None
    answers: dict[str, str] = Field(default_factory=dict)
    writing_task1_text: str | None = None
    writing_task2_text: str | None = None
    writing_task1_word_count: int = 0
    writing_task2_word_count: int = 0
    state_history: list[StateHistoryEntry] = Field(default_factory=list)
    retry_count: int = 0
    next_retry_at: datetime | None = None
    last_error: str | None = None
    created_at: datetime
    updated_at: datetime


class ScoringRunResponse(BaseModel):
    simulation: bool = False
    id: str
    session_id: str
    test_version: str
    rubric_version: str
    model_version: str
    prompt_version: str
    processing_time_ms: int
    confidence: float
    evidence: dict[str, Any] = Field(default_factory=dict)
    raw_score: int | None = None
    total_questions: int | None = None
    band_score: float
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    status: str
    created_at: datetime


class SessionDetailResponse(BaseModel):
    session: ExamSessionResponse
    test: ExamTestDetail
    scoring_run: ScoringRunResponse | None = None
    result: dict[str, Any] | None = None


class SessionResultResponse(BaseModel):
    session: ExamSessionResponse
    scoring_run: ScoringRunResponse
    result: dict[str, Any]
