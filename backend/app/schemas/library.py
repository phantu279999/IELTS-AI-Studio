from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MaterialSkill = Literal["reading", "listening", "writing", "speaking", "full_test"]
MaterialStatus = Literal["draft", "published"]
MaterialVisibility = Literal["public", "private"]
ReviewStatus = Literal["draft", "pending_review", "approved", "rejected"]
CompletionStatus = Literal["not_started", "in_progress", "completed"]


class AdminSpeakingQuestionInput(BaseModel):
    id: str | None = None
    part: Literal[1, 2, 3] = 1
    order_index: int = 1
    prompt_text: str
    cue_card_title: str | None = None
    cue_card_bullets: list[str] = Field(default_factory=list)
    prep_seconds: int = 0
    max_speaking_seconds: int = 45
    is_follow_up: bool = False
    sample_answer: str = ""


class LibraryMaterialItem(BaseModel):
    id: str
    slug: str
    title: str
    description: str
    skill: str
    test_format: str = "academic"
    level: str = "B2"
    band_range: str = "6.0-7.0"
    exam_type: str = "IELTS Academic"
    topic_tags: list[str] = Field(default_factory=list)
    duration_minutes: int
    question_count: int
    status: str = "published"
    owner_id: str | None = None
    owner_name: str | None = None
    owner_email: str | None = None
    visibility: MaterialVisibility = "public"
    is_official: bool = False
    review_status: ReviewStatus = "draft"
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    reviewed_by: str | None = None
    rejection_reason: str | None = None
    popularity_count: int = 0
    completion_status: CompletionStatus | None = None
    latest_session_id: str | None = None
    latest_band_score: float | None = None
    created_at: datetime


class LibraryFacets(BaseModel):
    skill: dict[str, int] = Field(default_factory=dict)
    level: dict[str, int] = Field(default_factory=dict)
    exam_type: dict[str, int] = Field(default_factory=dict)
    topic: dict[str, int] = Field(default_factory=dict)


class LibraryMaterialsResponse(BaseModel):
    items: list[LibraryMaterialItem]
    total: int
    page: int
    page_size: int
    total_pages: int
    facets: LibraryFacets


class AdminMaterialDetailResponse(LibraryMaterialItem):
    test_version: str = "v1.0.0"
    passage_title: str | None = None
    passage_content: str | None = None
    audio_url: str | None = None
    transcript: str | None = None
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None
    questions: list[dict[str, Any]] = Field(default_factory=list)
    speaking_questions: list[AdminSpeakingQuestionInput] = Field(default_factory=list)
    topic_theme: str | None = None
    instructions: str | None = None


class AdminMaterialUpsertRequest(BaseModel):
    slug: str | None = None
    title: str
    description: str = ""
    skill: MaterialSkill
    test_format: Literal["academic", "general_training"] = "academic"
    test_version: str = "v1.0.0"
    level: str = "B2"
    band_range: str = "6.0-7.0"
    exam_type: str = "IELTS Academic"
    topic_tags: list[str] = Field(default_factory=list)
    duration_minutes: int = 20
    status: MaterialStatus = "published"
    owner_id: str | None = None
    owner_name: str | None = None
    owner_email: str | None = None
    visibility: MaterialVisibility = "public"
    is_official: bool = False
    review_status: ReviewStatus = "draft"
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    reviewed_by: str | None = None
    rejection_reason: str | None = None
    popularity_count: int = 0

    # Reading
    passage_title: str | None = None
    passage_content: str | None = None

    # Listening
    audio_url: str | None = None
    transcript: str | None = None

    # Writing
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None

    # Objective questions
    questions: list[dict[str, Any]] = Field(default_factory=list)

    # Speaking
    topic_theme: str | None = None
    instructions: str | None = None
    speaking_questions: list[AdminSpeakingQuestionInput] = Field(default_factory=list)


class UserMaterialUpsertRequest(BaseModel):
    """User-owned material creation schema.

    Intentionally omits/ignores `is_official`, `visibility`, `status`, and `owner_id`:
    the server ALWAYS forces `visibility="private"`, `is_official=False`,
    `status="published"`, and `owner_id=current_user.id`.
    """

    model_config = ConfigDict(extra="ignore")

    slug: str | None = None
    title: str
    description: str = ""
    skill: MaterialSkill
    test_format: Literal["academic", "general_training"] = "academic"
    test_version: str = "v1.0.0"
    level: str = "B2"
    band_range: str = "6.0-7.0"
    exam_type: str = "IELTS Academic"
    topic_tags: list[str] = Field(default_factory=list)
    duration_minutes: int = 20

    # Reading
    passage_title: str | None = None
    passage_content: str | None = None

    # Listening
    audio_url: str | None = None
    transcript: str | None = None

    # Writing
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None

    # Objective questions
    questions: list[dict[str, Any]] = Field(default_factory=list)

    # Speaking
    topic_theme: str | None = None
    instructions: str | None = None
    speaking_questions: list[AdminSpeakingQuestionInput] = Field(default_factory=list)


class AdminMaterialPatchRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    skill: MaterialSkill | None = None
    test_format: Literal["academic", "general_training"] | None = None
    test_version: str | None = None
    level: str | None = None
    band_range: str | None = None
    exam_type: str | None = None
    topic_tags: list[str] | None = None
    duration_minutes: int | None = None
    status: MaterialStatus | None = None
    visibility: MaterialVisibility | None = None
    is_official: bool | None = None
    passage_title: str | None = None
    passage_content: str | None = None
    audio_url: str | None = None
    transcript: str | None = None
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None
    questions: list[dict[str, Any]] | None = None
    topic_theme: str | None = None
    instructions: str | None = None
    speaking_questions: list[AdminSpeakingQuestionInput] | None = None


class UserMaterialPatchRequest(BaseModel):
    """User-owned material patch schema (ignores privilege/visibility fields)."""

    model_config = ConfigDict(extra="ignore")

    title: str | None = None
    description: str | None = None
    skill: MaterialSkill | None = None
    test_format: Literal["academic", "general_training"] | None = None
    test_version: str | None = None
    level: str | None = None
    band_range: str | None = None
    exam_type: str | None = None
    topic_tags: list[str] | None = None
    duration_minutes: int | None = None
    passage_title: str | None = None
    passage_content: str | None = None
    audio_url: str | None = None
    transcript: str | None = None
    task1_prompt: str | None = None
    task1_min_words: int | None = None
    task1_chart_url: str | None = None
    task1_charts: list[str] | None = Field(default=None, max_length=3)
    task1_chart_type: str | None = None
    task2_prompt: str | None = None
    task2_min_words: int | None = None
    questions: list[dict[str, Any]] | None = None
    topic_theme: str | None = None
    instructions: str | None = None
    speaking_questions: list[AdminSpeakingQuestionInput] | None = None


class PublishStatusRequest(BaseModel):
    status: MaterialStatus


class BulkImportResponse(BaseModel):
    created_count: int
    items: list[LibraryMaterialItem]


class UploadAudioResponse(BaseModel):
    audio_url: str
    filename: str


class GenerateListeningAudioRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=15000)
    voice: str = Field(default="en-GB-SoniaNeural", max_length=64)
    rate: float = Field(default=1.0, ge=0.75, le=1.5)


class GenerateListeningAudioResponse(BaseModel):
    audio_url: str
    filename: str
    engine: Literal["edge-tts", "espeak-ng"]
    voice: str


class ReviewApproveRequest(BaseModel):
    is_official: bool = False


class ReviewRejectRequest(BaseModel):
    reason: str = Field(..., min_length=1, max_length=2000)

    @field_validator("reason")
    @classmethod
    def _must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Rejection reason must not be empty or whitespace-only.")
        return cleaned


class AdminReviewsResponse(BaseModel):
    items: list[LibraryMaterialItem]
    total: int
    page: int
    page_size: int
    total_pages: int
