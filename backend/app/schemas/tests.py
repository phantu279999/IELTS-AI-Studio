from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class TestQuestionPublic(BaseModel):
    id: str
    question_id: str
    question_number: int
    question_type: str  # "fill_blank" | "mcq" | "tfng" | "matching"
    prompt: str
    section: str | None = None
    instruction: str | None = None
    options: list[str] | None = None
    max_words: int | None = None
    max_numbers: int | None = None
    # Key/explanation fields only populated when include_key=True or in results
    accepted_answers: list[str] | None = None
    explanation_en: str | None = None
    explanation_vi: str | None = None


class ExamTestSummary(BaseModel):
    id: str
    slug: str
    title: str
    skill: Literal["reading", "listening", "writing", "speaking"]
    test_format: Literal["academic", "general_training"] = "academic"
    test_version: str
    duration_minutes: int
    description: str
    question_count: int


class ExamTestDetail(ExamTestSummary):
    passage_title: str | None = None
    passage_content: str | None = None
    audio_url: str | None = None
    transcript: str | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None
    questions: list[TestQuestionPublic] = Field(default_factory=list)
