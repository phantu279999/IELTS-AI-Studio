"""Add Phase 3 Library metadata columns to exam_tests

Revision ID: 0003_library_metadata
Revises: 0002_speaking_schema
Create Date: 2026-12-03 10:30:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_library_metadata"
down_revision: Union[str, None] = "0002_speaking_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("exam_tests", sa.Column("task1_chart_url", sa.String(length=512), nullable=True))
    op.add_column(
        "exam_tests",
        sa.Column("level", sa.String(length=16), nullable=False, server_default="B2"),
    )
    op.add_column(
        "exam_tests",
        sa.Column("band_range", sa.String(length=32), nullable=False, server_default="6.0-7.0"),
    )
    op.add_column(
        "exam_tests",
        sa.Column(
            "exam_type", sa.String(length=64), nullable=False, server_default="IELTS Academic"
        ),
    )
    op.add_column(
        "exam_tests",
        sa.Column("topic_tags_json", sa.JSON(), nullable=False, server_default="[]"),
    )
    op.add_column(
        "exam_tests",
        sa.Column("status", sa.String(length=16), nullable=False, server_default="published"),
    )
    op.add_column(
        "exam_tests",
        sa.Column("popularity_count", sa.Integer(), nullable=False, server_default="0"),
    )

    op.create_index("ix_exam_tests_level", "exam_tests", ["level"], unique=False)
    op.create_index("ix_exam_tests_exam_type", "exam_tests", ["exam_type"], unique=False)
    op.create_index("ix_exam_tests_status", "exam_tests", ["status"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_exam_tests_status", table_name="exam_tests")
    op.drop_index("ix_exam_tests_exam_type", table_name="exam_tests")
    op.drop_index("ix_exam_tests_level", table_name="exam_tests")

    op.drop_column("exam_tests", "popularity_count")
    op.drop_column("exam_tests", "status")
    op.drop_column("exam_tests", "topic_tags_json")
    op.drop_column("exam_tests", "exam_type")
    op.drop_column("exam_tests", "band_range")
    op.drop_column("exam_tests", "level")
    op.drop_column("exam_tests", "task1_chart_url")
