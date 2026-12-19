"""Unit & integration tests for the automatic NEEDS_RETRY background retry worker."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.engines.llm_base import AllLLMProvidersUnavailableError, LLMProvider
from app.engines.writing_pipeline import MockLLMProvider
from app.models.entities import ExamSession
from app.workers.retry_worker import ScoringRetryWorker


class _AlwaysUnavailableLLMProvider(LLMProvider):
    provider_name = "auto"
    model_version = "auto:unavailable"

    async def generate_json(self, system_prompt, user_prompt, schema, **kwargs):
        raise AllLLMProvidersUnavailableError(
            "Both Groq (429) and Gemini (503) are unavailable",
            status_code=503,
            attempts=6,
        )


@pytest_asyncio.fixture
async def retry_env():
    """Provide both an AsyncClient and the backing AsyncSession factory for worker tests."""
    from app.database import Base, get_db
    from app.main import app
    from app.seed import seed_database

    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with session_factory() as db:
        await seed_database(db)

    async def override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"identifier": "admin@ielts.local", "password": "Admin123456!"},
        )
        assert login_resp.status_code == 200
        client.headers["Authorization"] = f"Bearer {login_resp.json()['access_token']}"
        yield client, session_factory

    app.dependency_overrides.clear()
    await engine.dispose()


async def _create_writing_session_with_essay(client: AsyncClient) -> str:
    tests_resp = await client.get("/api/v1/tests")
    writing_test = next(t for t in tests_resp.json() if t["skill"] == "writing")

    sess_resp = await client.post(
        "/api/v1/sessions",
        json={"test_id": writing_test["id"], "user_id": "retry-worker-user"},
    )
    assert sess_resp.status_code == 201
    session_id = sess_resp.json()["id"]

    await client.patch(
        f"/api/v1/sessions/{session_id}/answers",
        json={
            "writing_task2_text": (
                "Public investment in renewable energy is essential for long-term economic "
                "resilience and climate stability. Governments should subsidize clean grids "
                "while encouraging private innovation across transport and industry."
            )
        },
    )
    return session_id


@pytest.mark.asyncio
async def test_first_unavailable_error_schedules_needs_retry_in_120s(retry_env) -> None:
    """Scenario 1: AllLLMProvidersUnavailableError -> NEEDS_RETRY, retry_count=1, next_retry_at ~120s."""
    client, _ = retry_env
    session_id = await _create_writing_session_with_essay(client)

    before = datetime.now(timezone.utc)
    with patch("app.routers.sessions._build_llm_provider", return_value=_AlwaysUnavailableLLMProvider()):
        sub_resp = await client.post(f"/api/v1/sessions/{session_id}/submit")
    after = datetime.now(timezone.utc)

    assert sub_resp.status_code == 200
    body = sub_resp.json()
    assert body["session"]["status"] == "NEEDS_RETRY"
    assert body["session"]["retry_count"] == 1
    assert body["session"]["next_retry_at"] is not None
    assert "unavailable" in (body["session"]["last_error"] or "").lower()

    # Verify GET /api/v1/sessions/{id} exposes retry_count & next_retry_at for frontend
    get_resp = await client.get(f"/api/v1/sessions/{session_id}")
    assert get_resp.status_code == 200
    sess_data = get_resp.json()["session"]
    assert sess_data["status"] == "NEEDS_RETRY"
    assert sess_data["retry_count"] == 1
    next_retry_dt = datetime.fromisoformat(sess_data["next_retry_at"].replace("Z", "+00:00"))
    if next_retry_dt.tzinfo is None:
        next_retry_dt = next_retry_dt.replace(tzinfo=timezone.utc)
    delta_sec = (next_retry_dt - before).total_seconds()
    assert 115 <= delta_sec <= 125 + (after - before).total_seconds()


@pytest.mark.asyncio
async def test_worker_skips_future_and_only_processes_due_sessions(retry_env) -> None:
    """Scenario 2: Worker ignores sessions with next_retry_at in the future and picks due ones."""
    client, session_factory = retry_env
    future_id = await _create_writing_session_with_essay(client)
    due_id = await _create_writing_session_with_essay(client)

    with patch("app.routers.sessions._build_llm_provider", return_value=_AlwaysUnavailableLLMProvider()):
        await client.post(f"/api/v1/sessions/{future_id}/submit")
        await client.post(f"/api/v1/sessions/{due_id}/submit")

    now = datetime.now(timezone.utc)
    async with session_factory() as db:
        future_sess = await db.get(ExamSession, future_id)
        due_sess = await db.get(ExamSession, due_id)
        assert future_sess is not None and due_sess is not None
        future_sess.next_retry_at = now + timedelta(minutes=5)
        due_sess.next_retry_at = now - timedelta(seconds=5)
        await db.commit()

    worker = ScoringRetryWorker(session_factory=session_factory, poll_interval_seconds=1, batch_size=5)
    with patch("app.routers.sessions._build_llm_provider", return_value=MockLLMProvider()):
        processed = await worker.process_due_sessions(now=now)

    assert processed == [due_id]

    future_resp = await client.get(f"/api/v1/sessions/{future_id}")
    due_resp = await client.get(f"/api/v1/sessions/{due_id}")
    assert future_resp.json()["session"]["status"] == "NEEDS_RETRY"
    assert due_resp.json()["session"]["status"] == "COMPLETED"


@pytest.mark.asyncio
async def test_worker_rescore_success_transitions_to_completed_and_clears_retry_fields(retry_env) -> None:
    """Scenario 3: Worker re-scores due session successfully -> COMPLETED, next_retry_at=None."""
    client, session_factory = retry_env
    session_id = await _create_writing_session_with_essay(client)

    with patch("app.routers.sessions._build_llm_provider", return_value=_AlwaysUnavailableLLMProvider()):
        await client.post(f"/api/v1/sessions/{session_id}/submit")

    future_now = datetime.now(timezone.utc) + timedelta(seconds=130)
    worker = ScoringRetryWorker(session_factory=session_factory, poll_interval_seconds=1, batch_size=5)

    with patch("app.routers.sessions._build_llm_provider", return_value=MockLLMProvider()):
        processed = await worker.process_due_sessions(now=future_now)

    assert processed == [session_id]

    detail = (await client.get(f"/api/v1/sessions/{session_id}")).json()
    assert detail["session"]["status"] == "COMPLETED"
    assert detail["session"]["next_retry_at"] is None
    assert detail["session"]["last_error"] is None
    assert detail["scoring_run"]["status"] == "COMPLETED"
    assert detail["scoring_run"]["band_score"] > 0


@pytest.mark.asyncio
async def test_exceeding_max_scoring_retries_marks_failed_and_stops_polling(retry_env) -> None:
    """Scenario 4: Exceeding MAX_SCORING_RETRIES (3) -> FAILED, next_retry_at=None, never re-claimed."""
    client, session_factory = retry_env
    session_id = await _create_writing_session_with_essay(client)

    worker = ScoringRetryWorker(session_factory=session_factory, poll_interval_seconds=1, batch_size=5)

    with patch("app.routers.sessions._build_llm_provider", return_value=_AlwaysUnavailableLLMProvider()):
        # Initial failure -> retry_count=1, NEEDS_RETRY
        resp = await client.post(f"/api/v1/sessions/{session_id}/submit")
        assert resp.json()["session"]["status"] == "NEEDS_RETRY"
        assert resp.json()["session"]["retry_count"] == 1

        # Retry #2 -> retry_count=2, still NEEDS_RETRY
        t = datetime.now(timezone.utc) + timedelta(seconds=130)
        assert await worker.process_due_sessions(now=t) == [session_id]
        s2 = (await client.get(f"/api/v1/sessions/{session_id}")).json()["session"]
        assert s2["status"] == "NEEDS_RETRY"
        assert s2["retry_count"] == 2

        # Retry #3 -> retry_count=3 (== MAX_SCORING_RETRIES), still NEEDS_RETRY
        t = t + timedelta(seconds=130)
        assert await worker.process_due_sessions(now=t) == [session_id]
        s3 = (await client.get(f"/api/v1/sessions/{session_id}")).json()["session"]
        assert s3["status"] == "NEEDS_RETRY"
        assert s3["retry_count"] == 3

        # Retry #4 -> retry_count=4 (> MAX_SCORING_RETRIES=3) -> FAILED & next_retry_at=None
        t = t + timedelta(seconds=130)
        assert await worker.process_due_sessions(now=t) == [session_id]
        s4 = (await client.get(f"/api/v1/sessions/{session_id}")).json()["session"]
        assert s4["status"] == "FAILED"
        assert s4["retry_count"] == 4
        assert s4["next_retry_at"] is None

        # Subsequent poll MUST NOT claim the FAILED session again
        t = t + timedelta(seconds=300)
        assert await worker.process_due_sessions(now=t) == []
