"""Initial schema for AI IELTS Mock Test Room & Vocabulary Hub

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-03 00:00:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "exam_tests",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("slug", sa.String(length=128), nullable=False, unique=True),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("skill", sa.String(length=32), nullable=False),
        sa.Column("test_format", sa.String(length=32), nullable=False, server_default="academic"),
        sa.Column("test_version", sa.String(length=64), nullable=False, server_default="v1.0.0"),
        sa.Column("duration_minutes", sa.Integer(), nullable=False, server_default="20"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("passage_title", sa.String(length=255), nullable=True),
        sa.Column("passage_content", sa.Text(), nullable=True),
        sa.Column("audio_url", sa.String(length=512), nullable=True),
        sa.Column("transcript", sa.Text(), nullable=True),
        sa.Column("task1_prompt", sa.Text(), nullable=True),
        sa.Column("task1_min_words", sa.Integer(), nullable=True),
        sa.Column("task2_prompt", sa.Text(), nullable=True),
        sa.Column("task2_min_words", sa.Integer(), nullable=True),
        sa.Column("questions_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_exam_tests_slug", "exam_tests", ["slug"], unique=True)
    op.create_index("ix_exam_tests_skill", "exam_tests", ["skill"], unique=False)

    op.create_table(
        "exam_sessions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "test_id",
            sa.String(length=36),
            sa.ForeignKey("exam_tests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.String(length=128), nullable=False, server_default="demo-user"),
        sa.Column("skill", sa.String(length=32), nullable=False),
        sa.Column("test_format", sa.String(length=32), nullable=False, server_default="academic"),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="CREATED"),
        sa.Column("is_locked", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("answers_json", sa.JSON(), nullable=False),
        sa.Column("writing_task1_text", sa.Text(), nullable=True),
        sa.Column("writing_task2_text", sa.Text(), nullable=True),
        sa.Column("writing_task1_word_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("writing_task2_word_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("state_history_json", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_exam_sessions_test_id", "exam_sessions", ["test_id"], unique=False)
    op.create_index("ix_exam_sessions_user_id", "exam_sessions", ["user_id"], unique=False)
    op.create_index("ix_exam_sessions_status", "exam_sessions", ["status"], unique=False)

    op.create_table(
        "scoring_runs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "session_id",
            sa.String(length=36),
            sa.ForeignKey("exam_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("test_version", sa.String(length=64), nullable=False, server_default="v1.0.0"),
        sa.Column("rubric_version", sa.String(length=64), nullable=False, server_default="ielts-v1"),
        sa.Column(
            "model_version", sa.String(length=128), nullable=False, server_default="deterministic-v1"
        ),
        sa.Column("prompt_version", sa.String(length=64), nullable=False, server_default="n/a"),
        sa.Column("processing_time_ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("confidence", sa.Float(), nullable=False, server_default="1.0"),
        sa.Column("evidence_json", sa.JSON(), nullable=False),
        sa.Column("raw_score", sa.Integer(), nullable=True),
        sa.Column("total_questions", sa.Integer(), nullable=True),
        sa.Column("band_score", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("is_official", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column(
            "score_label",
            sa.String(length=64),
            nullable=False,
            server_default="AI Estimated Band Score",
        ),
        sa.Column("result_json", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="COMPLETED"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_scoring_runs_session_id", "scoring_runs", ["session_id"], unique=False)

    op.create_table(
        "vocabulary_words",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("word", sa.String(length=128), nullable=False, unique=True),
        sa.Column("ipa", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("part_of_speech", sa.String(length=64), nullable=False, server_default="noun"),
        sa.Column("meaning_vi", sa.Text(), nullable=False),
        sa.Column("collocations_json", sa.JSON(), nullable=False),
        sa.Column("example_sentence", sa.Text(), nullable=False),
        sa.Column("topic", sa.String(length=64), nullable=False),
        sa.Column("target_band", sa.String(length=16), nullable=False),
    )
    op.create_index("ix_vocabulary_words_word", "vocabulary_words", ["word"], unique=True)
    op.create_index("ix_vocabulary_words_topic", "vocabulary_words", ["topic"], unique=False)
    op.create_index(
        "ix_vocabulary_words_target_band", "vocabulary_words", ["target_band"], unique=False
    )

    op.create_table(
        "user_vocab_progress",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=128), nullable=False, server_default="demo-user"),
        sa.Column(
            "word_id",
            sa.String(length=36),
            sa.ForeignKey("vocabulary_words.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("repetitions", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ease_factor", sa.Float(), nullable=False, server_default="2.5"),
        sa.Column("interval_days", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_review_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "word_id", name="uq_user_vocab_word"),
    )
    op.create_index("ix_user_vocab_progress_user_id", "user_vocab_progress", ["user_id"], unique=False)
    op.create_index("ix_user_vocab_progress_word_id", "user_vocab_progress", ["word_id"], unique=False)


def downgrade() -> None:
    op.drop_table("user_vocab_progress")
    op.drop_table("vocabulary_words")
    op.drop_table("scoring_runs")
    op.drop_table("exam_sessions")
    op.drop_table("exam_tests")
