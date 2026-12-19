"""Concurrency-safe background retry worker for `NEEDS_RETRY` exam sessions.

Polls every `RETRY_POLL_INTERVAL_SECONDS` (default 30s) for sessions with
`status == 'NEEDS_RETRY'` and `next_retry_at <= now()`.

Concurrency safety:
    - Uses `SELECT ... FOR UPDATE SKIP LOCKED` (batch size 5) on PostgreSQL so
      multiple API replicas/containers never claim the same session twice.
    - Immediately transitions claimed sessions to `SCORING` and commits before
      invoking the Writing or Speaking scoring pipeline.
    - Wraps every individual session in `try/except` so a single failure never
      terminates the worker loop.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.entities import ExamSession, ExamTest
from app.state_machine import ExamState, transition_session

logger = logging.getLogger(__name__)


class ScoringRetryWorker:
    """Asyncio background worker that automatically re-scores due `NEEDS_RETRY` sessions."""

    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
        poll_interval_seconds: int | None = None,
        batch_size: int = 5,
    ) -> None:
        self.session_factory = session_factory or AsyncSessionLocal
        self.poll_interval_seconds = (
            poll_interval_seconds
            if poll_interval_seconds is not None
            else settings.retry_poll_interval_seconds
        )
        self.batch_size = max(1, batch_size)
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    async def _claim_due_sessions(self, now: datetime) -> list[tuple[str, str, int]]:
        """Claim up to `batch_size` due `NEEDS_RETRY` sessions and mark them `SCORING`."""
        claimed: list[tuple[str, str, int]] = []
        async with self.session_factory() as db:
            stmt = (
                select(ExamSession)
                .where(
                    ExamSession.status == ExamState.NEEDS_RETRY.value,
                    ExamSession.next_retry_at.is_not(None),
                    ExamSession.next_retry_at <= now,
                )
                .order_by(ExamSession.next_retry_at.asc())
                .limit(self.batch_size)
            )
            # PostgreSQL row-level locking prevents duplicate work across replicas
            if db.bind is not None and db.bind.dialect.name != "sqlite":
                stmt = stmt.with_for_update(skip_locked=True)

            due_sessions = (await db.execute(stmt)).scalars().all()
            if not due_sessions:
                return []

            for session in due_sessions:
                transition_session(
                    session,
                    ExamState.SCORING,
                    note=f"Retry worker claimed session (retry_count={session.retry_count})",
                )
                claimed.append((session.id, session.skill, session.retry_count or 0))

            # Commit state change to SCORING immediately before calling scoring pipelines
            await db.commit()

        return claimed

    async def _rescore_single_session(self, session_id: str, skill: str, retry_count: int) -> None:
        """Re-run the appropriate scoring pipeline for a single claimed session."""
        from app.routers.sessions import execute_writing_scoring
        from app.routers.speaking import _execute_speaking_scoring

        logger.info(
            "Retry worker starting re-score: session_id=%s skill=%s retry_count=%d",
            session_id,
            skill,
            retry_count,
        )
        async with self.session_factory() as db:
            session = await db.get(ExamSession, session_id)
            if session is None:
                logger.warning("Retry worker: session_id=%s no longer exists", session_id)
                return

            if skill == "writing":
                test = await db.get(ExamTest, session.test_id)
                if test is None:
                    logger.error("Retry worker: test_id=%s missing for session_id=%s", session.test_id, session_id)
                    transition_session(session, ExamState.FAILED, note="Associated test not found during retry")
                    session.next_retry_at = None
                    await db.commit()
                    return
                await execute_writing_scoring(db, session, test)
            elif skill == "speaking":
                await _execute_speaking_scoring(db, session_id)
                await db.refresh(session)
            else:
                logger.warning(
                    "Retry worker: unsupported skill=%s for session_id=%s; marking FAILED",
                    skill,
                    session_id,
                )
                transition_session(session, ExamState.FAILED, note=f"Unsupported retry skill: {skill}")
                session.next_retry_at = None
                await db.commit()
                return

            logger.info(
                "Retry worker finished: session_id=%s retry_count=%d final_status=%s next_retry_at=%s",
                session.id,
                session.retry_count,
                session.status,
                session.next_retry_at,
            )

    async def process_due_sessions(self, *, now: datetime | None = None) -> list[str]:
        """Run one poll cycle: claim due sessions and re-score each safely."""
        current_time = now or datetime.now(timezone.utc)
        claimed = await self._claim_due_sessions(current_time)
        processed_ids: list[str] = []

        for session_id, skill, retry_count in claimed:
            try:
                await self._rescore_single_session(session_id, skill, retry_count)
                processed_ids.append(session_id)
            except Exception as exc:  # pragma: no cover - defensive loop guard
                logger.exception(
                    "Retry worker unhandled error on session_id=%s retry_count=%d: %s",
                    session_id,
                    retry_count,
                    exc,
                )
                try:
                    async with self.session_factory() as db:
                        sess = await db.get(ExamSession, session_id)
                        if sess is not None and sess.status == ExamState.SCORING.value:
                            sess.last_error = str(exc)[:2000]
                            sess.next_retry_at = None
                            transition_session(sess, ExamState.FAILED, note=f"Unhandled retry worker error: {exc}")
                            await db.commit()
                except Exception:
                    logger.exception("Failed to mark session_id=%s as FAILED after unhandled error", session_id)

        return processed_ids

    async def _run_loop(self) -> None:
        logger.info(
            "ScoringRetryWorker started (poll_interval=%ds, batch_size=%d, max_retries=%d, delay=%ds)",
            self.poll_interval_seconds,
            self.batch_size,
            settings.max_scoring_retries,
            settings.retry_delay_seconds,
        )
        while not self._stop_event.is_set():
            try:
                await self.process_due_sessions()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("ScoringRetryWorker poll cycle failed; continuing loop")

            try:
                await asyncio.wait_for(
                    self._stop_event.wait(),
                    timeout=max(1, self.poll_interval_seconds),
                )
            except asyncio.TimeoutError:
                continue

        logger.info("ScoringRetryWorker stopped cleanly.")

    def start(self) -> None:
        """Launch the background asyncio task (idempotent)."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._run_loop(), name="scoring-retry-worker")

    async def stop(self) -> None:
        """Gracefully signal and await termination of the background task."""
        self._stop_event.set()
        if self._task is None:
            return
        self._task.cancel()
        try:
            await self._task
        except asyncio.CancelledError:
            pass
        self._task = None


retry_worker = ScoringRetryWorker()
