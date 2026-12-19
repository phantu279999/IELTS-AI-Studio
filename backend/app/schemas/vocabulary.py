from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

FlashcardRating = Literal["again", "hard", "good", "easy"]


class VocabProgressSchema(BaseModel):
    repetitions: int = 0
    ease_factor: float = 2.5
    interval_days: int = 0
    next_review_at: datetime
    last_reviewed_at: datetime | None = None
    last_rating: str | None = None


class VocabTopicSummary(BaseModel):
    topic: str
    total_words: int
    due_count: int


class VocabularyWordResponse(BaseModel):
    id: str
    word: str
    ipa: str
    part_of_speech: str
    meaning_vi: str
    collocations: list[str] = Field(default_factory=list)
    example_sentence: str
    topic: str
    target_band: str
    is_due: bool = True
    progress: VocabProgressSchema


class FlashcardReviewRequest(BaseModel):
    rating: FlashcardRating


class ReviewWordRequest(BaseModel):
    rating: FlashcardRating
    user_id: str | None = None  # Ignored; authenticated current_user.id is always used


class ReviewWordResponse(BaseModel):
    word_id: str
    repetitions: int
    ease_factor: float
    interval_days: int
    next_review_at: datetime
    quality: int
    last_rating: str | None = None


class FlashcardTopicStats(BaseModel):
    topic: str
    total_words: int
    studied_count: int
    mastered_count: int
    due_count: int


class FlashcardStatsResponse(BaseModel):
    total_words: int
    studied_count: int
    mastered_count: int
    due_today_count: int
    by_topic: list[FlashcardTopicStats] = Field(default_factory=list)
