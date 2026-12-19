import os
import sys
import tempfile
from pathlib import Path

# Ensure backend/ is on sys.path and use in-memory SQLite + mock providers for tests
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///:memory:"
os.environ["LLM_PROVIDER"] = "mock"
os.environ["STT_PROVIDER"] = "mock"
os.environ["PRONUNCIATION_PROVIDER"] = "mock"
os.environ["AUDIO_STORAGE_BACKEND"] = "local"
os.environ["AUDIO_STORAGE_DIR"] = tempfile.mkdtemp(prefix="ielts_test_audio_")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


@pytest_asyncio.fixture
async def api_client():
    """Provide an AsyncClient wired to a fresh in-memory SQLite database seeded with test data."""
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
        yield client

    app.dependency_overrides.clear()
    await engine.dispose()


async def login_as_admin(client: AsyncClient) -> dict[str, str]:
    resp = await client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@ielts.local", "password": "Admin123456!"},
    )
    assert resp.status_code == 200, f"Admin login failed: {resp.text}"
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


async def register_user_headers(
    client: AsyncClient,
    email: str,
    username: str,
    password: str = "TestPass123!",
    full_name: str = "Test User",
) -> tuple[dict, dict[str, str]]:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": full_name,
            "password": password,
        },
    )
    assert resp.status_code == 201, f"Register failed for {email}: {resp.text}"
    data = resp.json()
    return data["user"], {"Authorization": f"Bearer {data['access_token']}"}


@pytest_asyncio.fixture
async def auth_headers(api_client: AsyncClient) -> dict[str, str]:
    """Return Bearer Authorization headers for the seeded default admin user."""
    return await login_as_admin(api_client)
