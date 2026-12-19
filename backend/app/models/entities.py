from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_staff: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class ExamTest(Base):
    visual_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    __tablename__ = "exam_tests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    slug: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    skill: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    test_format: Mapped[str] = mapped_column(String(32), default="academic", nullable=False)
    test_version: Mapped[str] = mapped_column(String(64), default="v1.0.0", nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)

    # Reading fields
    passage_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    passage_content: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Listening fields
    audio_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    transcript: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Writing fields
    task1_prompt: Mapped[str | None] = mapped_column(Text, nullable=True)
    task1_min_words: Mapped[int | None] = mapped_column(Integer, nullable=True)
    task1_chart_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    task2_prompt: Mapped[str | None] = mapped_column(Text, nullable=True)
    task2_min_words: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # Phase 3 Library Metadata
    level: Mapped[str] = mapped_column(String(16), default="B2", index=True, nullable=False)
    band_range: Mapped[str] = mapped_column(String(32), default="6.0-7.0", nullable=False)
    exam_type: Mapped[str] = mapped_column(
        String(64), default="IELTS Academic", index=True, nullable=False
    )
    topic_tags_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), default="published", index=True, nullable=False
    )
    popularity_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Phase 4 Ownership & RBAC
    owner_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    visibility: Mapped[str] = mapped_column(
        String(16), default="public", index=True, nullable=False
    )
    is_official: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    # Phase 5 Material Review Workflow
    review_status: Mapped[str] = mapped_column(
        String(24), default="draft", index=True, nullable=False
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True, nullable=True
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewed_by: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Questions payload for Reading/Listening
    questions_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    sessions: Mapped[list[ExamSession]] = relationship(
        "ExamSession", back_populates="test", cascade="all, delete-orphan"
    )


class ExamSession(Base):
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True),nullable=True)
    exam_mode: Mapped[str | None] = mapped_column(String(16),nullable=True)
    writing_snapshot: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    __tablename__ = "exam_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    test_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("exam_tests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    skill: Mapped[str] = mapped_column(String(32), nullable=False)
    test_format: Mapped[str] = mapped_column(String(32), default="academic", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="CREATED", index=True, nullable=False)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    answers_json: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    writing_task1_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    writing_task2_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    writing_task1_word_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    writing_task2_word_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    state_history_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )

    # Background retry tracking for NEEDS_RETRY sessions
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_retry_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True, nullable=True
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    test: Mapped[ExamTest] = relationship("ExamTest", back_populates="sessions")
    scoring_runs: Mapped[list[ScoringRun]] = relationship(
        "ScoringRun", back_populates="session", cascade="all, delete-orphan"
    )


class ScoringRun(Base):
    __tablename__ = "scoring_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("exam_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    test_version: Mapped[str] = mapped_column(String(64), default="v1.0.0", nullable=False)
    rubric_version: Mapped[str] = mapped_column(String(64), default="ielts-v1", nullable=False)
    model_version: Mapped[str] = mapped_column(String(128), default="deterministic-v1", nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(64), default="n/a", nullable=False)
    processing_time_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    evidence_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)

    raw_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_questions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    band_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    is_official: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    score_label: Mapped[str] = mapped_column(
        String(64), default="AI Estimated Band Score", nullable=False
    )

    result_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="COMPLETED", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    session: Mapped[ExamSession] = relationship("ExamSession", back_populates="scoring_runs")


class VocabularyWord(Base):
    __tablename__ = "vocabulary_words"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    word: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    ipa: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    part_of_speech: Mapped[str] = mapped_column(String(64), default="noun", nullable=False)
    meaning_vi: Mapped[str] = mapped_column(Text, nullable=False)
    collocations_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    example_sentence: Mapped[str] = mapped_column(Text, nullable=False)
    topic: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    target_band: Mapped[str] = mapped_column(String(16), index=True, nullable=False)

    progress_entries: Mapped[list[UserVocabProgress]] = relationship(
        "UserVocabProgress", back_populates="word", cascade="all, delete-orphan"
    )


class UserVocabProgress(Base):
    __tablename__ = "user_vocab_progress"
    __table_args__ = (UniqueConstraint("user_id", "word_id", name="uq_user_vocab_word"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    word_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("vocabulary_words.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    repetitions: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    ease_factor: Mapped[float] = mapped_column(Float, default=2.5, nullable=False)
    interval_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_review_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    last_reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    word: Mapped[VocabularyWord] = relationship("VocabularyWord", back_populates="progress_entries")


class UserFlashcardProgress(Base):
    __tablename__ = "user_flashcard_progress"
    __table_args__ = (
        UniqueConstraint("user_id", "vocab_id", name="uq_user_flashcard_progress_user_vocab"),
        Index("ix_user_flashcard_progress_user_due", "user_id", "next_review_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    vocab_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("vocabulary_words.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    ease_factor: Mapped[float] = mapped_column(Float, default=2.5, nullable=False)
    interval_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    repetitions: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_review_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    last_reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_rating: Mapped[str | None] = mapped_column(String(16), nullable=True)

    word: Mapped[VocabularyWord] = relationship("VocabularyWord")


class SpeakingTest(Base):
    __tablename__ = "speaking_tests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    exam_test_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("exam_tests.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    topic_theme: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    instructions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    exam_test: Mapped[ExamTest] = relationship("ExamTest")
    questions: Mapped[list[SpeakingQuestion]] = relationship(
        "SpeakingQuestion",
        back_populates="speaking_test",
        cascade="all, delete-orphan",
        order_by="SpeakingQuestion.order_index",
    )


class SpeakingQuestion(Base):
    __tablename__ = "speaking_questions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    speaking_test_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("speaking_tests.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    part: Mapped[int] = mapped_column(Integer, nullable=False)  # 1, 2, or 3
    order_index: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt_text: Mapped[str] = mapped_column(Text, nullable=False)
    cue_card_title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cue_card_bullets_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    prep_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_speaking_seconds: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    is_follow_up: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sample_answer: Mapped[str] = mapped_column(Text, default="", nullable=False)

    speaking_test: Mapped[SpeakingTest] = relationship("SpeakingTest", back_populates="questions")


class SpeakingAnswer(Base):
    __tablename__ = "speaking_answers"
    __table_args__ = (
        UniqueConstraint("session_id", "question_id", name="uq_speaking_session_question"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("exam_sessions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    question_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("speaking_questions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    part: Mapped[int] = mapped_column(Integer, nullable=False)
    audio_path: Mapped[str] = mapped_column(String(512), nullable=False)
    audio_url: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), default="audio/wav", nullable=False)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    prep_duration_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    speaking_duration_sec: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    replay_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    disconnect_events_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )

    audio_quality_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    transcript_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    fluency_metrics_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    pronunciation_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    session: Mapped[ExamSession] = relationship("ExamSession")
    question: Mapped[SpeakingQuestion] = relationship("SpeakingQuestion")


class WritingNote(Base):
    """Reusable writing examples, private upgrades and learner review state."""
    __tablename__ = "writing_notes"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))
    content: Mapped[dict[str, Any]] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class WritingVisual(Base):
    """A single immutable image set shared by submissions of the same test."""
    __tablename__ = "writing_visuals"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    test_id: Mapped[str] = mapped_column(ForeignKey("exam_tests.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    images: Mapped[list[str]] = mapped_column(JSON)


class StudyDeck(Base):
    __tablename__ = "study_decks"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(120))
    visibility: Mapped[str] = mapped_column(String(12), default="private", index=True)
    share_key: Mapped[str | None] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class StudyCard(Base):
    __tablename__ = "study_cards"
    __table_args__ = (UniqueConstraint("deck_id", "identity", name="uq_study_deck_sense"),)
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    deck_id: Mapped[str] = mapped_column(ForeignKey("study_decks.id", ondelete="CASCADE"), index=True)
    identity: Mapped[str] = mapped_column(String(64))
    fields: Mapped[dict] = mapped_column(JSON)
    note: Mapped[str] = mapped_column(Text, default="")
    progress: Mapped[dict] = mapped_column(JSON, default=dict)
    next_review_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class DictionaryEntry(Base):
    __tablename__ = "dictionary_entries"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    fields: Mapped[dict] = mapped_column(JSON)
