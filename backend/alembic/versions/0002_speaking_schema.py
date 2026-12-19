"""Add Speaking tables (speaking_tests, speaking_questions, speaking_answers)

Revision ID: 0002_speaking_schema
Revises: 0001_initial_schema
Create Date: 2026-12-03 10:15:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_speaking_schema"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "speaking_tests",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "exam_test_id",
            sa.String(length=36),
            sa.ForeignKey("exam_tests.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("topic_theme", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("instructions", sa.Text(), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_speaking_tests_exam_test_id", "speaking_tests", ["exam_test_id"], unique=True)

    op.create_table(
        "speaking_questions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "speaking_test_id",
            sa.String(length=36),
            sa.ForeignKey("speaking_tests.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("part", sa.Integer(), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False),
        sa.Column("prompt_text", sa.Text(), nullable=False),
        sa.Column("cue_card_title", sa.String(length=255), nullable=True),
        sa.Column("cue_card_bullets_json", sa.JSON(), nullable=False),
        sa.Column("prep_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_speaking_seconds", sa.Integer(), nullable=False, server_default="45"),
        sa.Column("is_follow_up", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("sample_answer", sa.Text(), nullable=False, server_default=""),
    )
    op.create_index(
        "ix_speaking_questions_speaking_test_id",
        "speaking_questions",
        ["speaking_test_id"],
        unique=False,
    )

    op.create_table(
        "speaking_answers",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "session_id",
            sa.String(length=36),
            sa.ForeignKey("exam_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "question_id",
            sa.String(length=36),
            sa.ForeignKey("speaking_questions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("part", sa.Integer(), nullable=False),
        sa.Column("audio_path", sa.String(length=512), nullable=False),
        sa.Column("audio_url", sa.String(length=512), nullable=False),
        sa.Column("mime_type", sa.String(length=128), nullable=False, server_default="audio/wav"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("prep_duration_sec", sa.Float(), nullable=False, server_default="0"),
        sa.Column("speaking_duration_sec", sa.Float(), nullable=False, server_default="0"),
        sa.Column("replay_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("disconnect_events_json", sa.JSON(), nullable=False),
        sa.Column("audio_quality_json", sa.JSON(), nullable=True),
        sa.Column("transcript_json", sa.JSON(), nullable=True),
        sa.Column("fluency_metrics_json", sa.JSON(), nullable=True),
        sa.Column("pronunciation_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("session_id", "question_id", name="uq_speaking_session_question"),
    )
    op.create_index("ix_speaking_answers_session_id", "speaking_answers", ["session_id"], unique=False)
    op.create_index(
        "ix_speaking_answers_question_id", "speaking_answers", ["question_id"], unique=False
    )


def downgrade() -> None:
    op.drop_table("speaking_answers")
    op.drop_table("speaking_questions")
    op.drop_table("speaking_tests")
