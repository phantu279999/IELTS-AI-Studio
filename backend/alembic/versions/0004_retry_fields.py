"""Add retry tracking columns to exam_sessions

Revision ID: 0004_retry_fields
Revises: 0003_library_metadata
Create Date: 2026-12-05 11:32:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0004_retry_fields"
down_revision: Union[str, None] = "0003_library_metadata"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "exam_sessions",
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "exam_sessions",
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "exam_sessions",
        sa.Column("last_error", sa.Text(), nullable=True),
    )
    op.create_index(
        "ix_exam_sessions_next_retry_at",
        "exam_sessions",
        ["next_retry_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_exam_sessions_next_retry_at", table_name="exam_sessions")
    op.drop_column("exam_sessions", "last_error")
    op.drop_column("exam_sessions", "next_retry_at")
    op.drop_column("exam_sessions", "retry_count")
