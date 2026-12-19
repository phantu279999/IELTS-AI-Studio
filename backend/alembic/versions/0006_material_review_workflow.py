"""Add Phase 5 material review workflow columns to exam_tests

Revision ID: 0006_material_review_workflow
Revises: 0005_auth_and_material_rbac
Create Date: 2026-12-05 11:50:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0006_material_review_workflow"
down_revision: Union[str, None] = "0005_auth_and_material_rbac"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "exam_tests",
        sa.Column("review_status", sa.String(length=24), nullable=False, server_default="draft"),
    )
    op.add_column(
        "exam_tests",
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "exam_tests",
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "exam_tests",
        sa.Column(
            "reviewed_by",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "exam_tests",
        sa.Column("rejection_reason", sa.Text(), nullable=True),
    )

    op.create_index("ix_exam_tests_review_status", "exam_tests", ["review_status"], unique=False)
    op.create_index("ix_exam_tests_submitted_at", "exam_tests", ["submitted_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_exam_tests_submitted_at", table_name="exam_tests")
    op.drop_index("ix_exam_tests_review_status", table_name="exam_tests")
    op.drop_column("exam_tests", "rejection_reason")
    op.drop_column("exam_tests", "reviewed_by")
    op.drop_column("exam_tests", "reviewed_at")
    op.drop_column("exam_tests", "submitted_at")
    op.drop_column("exam_tests", "review_status")
