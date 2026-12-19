"""Add user_flashcard_progress table and user_id FK on exam_sessions

Revision ID: 0007_user_isolation_and_flashcards
Revises: 0006_material_review_workflow
Create Date: 2026-12-05 11:55:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0007_user_isolation_and_flashcards"
down_revision: Union[str, None] = "0006_material_review_workflow"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_flashcard_progress",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "vocab_id",
            sa.String(length=36),
            sa.ForeignKey("vocabulary_words.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("ease_factor", sa.Float(), nullable=False, server_default="2.5"),
        sa.Column("interval_days", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("repetitions", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_review_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_rating", sa.String(length=16), nullable=True),
        sa.UniqueConstraint("user_id", "vocab_id", name="uq_user_flashcard_progress_user_vocab"),
    )
    op.create_index(
        "ix_user_flashcard_progress_user_id",
        "user_flashcard_progress",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_user_flashcard_progress_vocab_id",
        "user_flashcard_progress",
        ["vocab_id"],
        unique=False,
    )
    op.create_index(
        "ix_user_flashcard_progress_user_due",
        "user_flashcard_progress",
        ["user_id", "next_review_at"],
        unique=False,
    )

    with op.batch_alter_table("exam_sessions") as batch_op:
        batch_op.alter_column(
            "user_id",
            existing_type=sa.String(length=128),
            type_=sa.String(length=36),
            nullable=True,
        )


def downgrade() -> None:
    with op.batch_alter_table("exam_sessions") as batch_op:
        batch_op.alter_column(
            "user_id",
            existing_type=sa.String(length=36),
            type_=sa.String(length=128),
            nullable=False,
        )

    op.drop_index("ix_user_flashcard_progress_user_due", table_name="user_flashcard_progress")
    op.drop_index("ix_user_flashcard_progress_vocab_id", table_name="user_flashcard_progress")
    op.drop_index("ix_user_flashcard_progress_user_id", table_name="user_flashcard_progress")
    op.drop_table("user_flashcard_progress")
