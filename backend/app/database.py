from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import StaticPool

from app.config import settings


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy ORM models."""


def create_engine_for_url(database_url: str) -> AsyncEngine:
    """Create an async SQLAlchemy engine compatible with PostgreSQL and SQLite."""
    kwargs: dict = {"echo": False, "future": True}
    if database_url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in database_url:
            kwargs["poolclass"] = StaticPool
    else:
        kwargs["pool_pre_ping"] = True
    return create_async_engine(database_url, **kwargs)


engine: AsyncEngine = create_engine_for_url(settings.database_url)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()


_EXAM_TESTS_MIGRATION_COLUMNS: tuple[tuple[str, str], ...] = (
    ("visual_id", "VARCHAR(36)"),
    ("task1_chart_url", "VARCHAR(512)"),
    ("level", "VARCHAR(16) NOT NULL DEFAULT 'B2'"),
    ("band_range", "VARCHAR(32) NOT NULL DEFAULT '6.0-7.0'"),
    ("exam_type", "VARCHAR(64) NOT NULL DEFAULT 'IELTS Academic'"),
    ("topic_tags_json", "JSON NOT NULL DEFAULT '[]'"),
    ("status", "VARCHAR(16) NOT NULL DEFAULT 'published'"),
    ("popularity_count", "INTEGER NOT NULL DEFAULT 0"),
    ("owner_id", "VARCHAR(36)"),
    ("visibility", "VARCHAR(16) NOT NULL DEFAULT 'public'"),
    ("is_official", "BOOLEAN NOT NULL DEFAULT FALSE"),
    ("review_status", "VARCHAR(24) NOT NULL DEFAULT 'draft'"),
    ("submitted_at", "TIMESTAMP WITH TIME ZONE"),
    ("reviewed_at", "TIMESTAMP WITH TIME ZONE"),
    ("reviewed_by", "VARCHAR(36)"),
    ("rejection_reason", "TEXT"),
)

_EXAM_SESSIONS_MIGRATION_COLUMNS: tuple[tuple[str, str], ...] = (
    ("deadline","TIMESTAMP WITH TIME ZONE"),
    ("exam_mode","VARCHAR(16)"),
    ("writing_snapshot", "JSON"),
    ("retry_count", "INTEGER NOT NULL DEFAULT 0"),
    ("next_retry_at", "TIMESTAMP WITH TIME ZONE"),
    ("last_error", "TEXT"),
)


def _ensure_schema_columns(sync_conn: Connection) -> None:
    """Safely add newly introduced columns to pre-existing databases."""
    inspector = inspect(sync_conn)
    table_names = set(inspector.get_table_names())

    if "exam_tests" in table_names:
        existing_cols = {col["name"] for col in inspector.get_columns("exam_tests")}
        for col_name, col_ddl in _EXAM_TESTS_MIGRATION_COLUMNS:
            if col_name not in existing_cols:
                sync_conn.execute(text(f"ALTER TABLE exam_tests ADD COLUMN {col_name} {col_ddl}"))

    if "exam_sessions" in table_names:
        existing_cols = {col["name"] for col in inspector.get_columns("exam_sessions")}
        for col_name, col_ddl in _EXAM_SESSIONS_MIGRATION_COLUMNS:
            if col_name not in existing_cols:
                sync_conn.execute(text(f"ALTER TABLE exam_sessions ADD COLUMN {col_name} {col_ddl}"))


async def init_db(target_engine: AsyncEngine | None = None) -> None:
    """Create all database tables and backfill missing columns (idempotent)."""
    from app import models  # noqa: F401 - ensure all ORM models are registered

    eng = target_engine or engine
    async with eng.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(_ensure_schema_columns)
