"""Add users table and RBAC columns (owner_id, visibility, is_official) on exam_tests

Revision ID: 0005_auth_and_material_rbac
Revises: 0004_retry_fields
Create Date: 2026-12-05 11:40:00
"""
from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0005_auth_and_material_rbac"
down_revision: Union[str, None] = "0004_retry_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False, unique=True),
        sa.Column("username", sa.String(length=64), nullable=False, unique=True),
        sa.Column("full_name", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("is_staff", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("is_superuser", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)
    op.create_index("ix_users_username", "users", ["username"], unique=True)

    op.add_column(
        "exam_tests",
        sa.Column(
            "owner_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "exam_tests",
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="public"),
    )
    op.add_column(
        "exam_tests",
        sa.Column("is_official", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index("ix_exam_tests_owner_id", "exam_tests", ["owner_id"], unique=False)
    op.create_index("ix_exam_tests_visibility", "exam_tests", ["visibility"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_exam_tests_visibility", table_name="exam_tests")
    op.drop_index("ix_exam_tests_owner_id", table_name="exam_tests")
    op.drop_column("exam_tests", "is_official")
    op.drop_column("exam_tests", "visibility")
    op.drop_column("exam_tests", "owner_id")

    op.drop_index("ix_users_username", table_name="users")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
