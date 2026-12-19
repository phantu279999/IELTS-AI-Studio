from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class MeHistoryItem(BaseModel):
    id: str
    test_id: str
    test_title: str
    skill: Literal["reading", "listening", "writing", "speaking"]
    test_format: str = "academic"
    status: str
    is_locked: bool
    band_score: float | None = None
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    retry_count: int = 0
    next_retry_at: datetime | None = None
    started_at: datetime | None = None
    submitted_at: datetime | None = None
    created_at: datetime


class MeHistoryResponse(BaseModel):
    items: list[MeHistoryItem]
    total: int
    page: int
    page_size: int
    total_pages: int


class MeSkillAverages(BaseModel):
    reading: float | None = None
    listening: float | None = None
    writing: float | None = None
    speaking: float | None = None


class MeBandTrendPoint(BaseModel):
    session_id: str
    skill: Literal["reading", "listening", "writing", "speaking"]
    test_title: str
    band_score: float
    completed_at: datetime


class MeStatsResponse(BaseModel):
    total_sessions: int = 0
    completed_sessions: int = 0
    average_overall_band: float | None = None
    skill_averages: MeSkillAverages = Field(default_factory=MeSkillAverages)
    band_trend: list[MeBandTrendPoint] = Field(default_factory=list)
