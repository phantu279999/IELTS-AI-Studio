import pytest
from sqlalchemy.ext.asyncio import create_async_engine
from app import production as ops
from app.config import Settings


def config(**changes):
    fields = dict(production=True, database_url="postgresql+asyncpg://app:01234567890123456789@postgres/db",
        jwt_secret_key="x"*64, default_admin_password="strong-password-unique", cors_origins=["https://learn.example.com"])
    return Settings(_env_file=None, **(fields | changes))


@pytest.mark.parametrize("bad", [dict(jwt_secret_key="dev-"+("a"*64)), dict(cors_origins=["*"]),
    dict(default_admin_password="Admin123456!"),dict(database_url="sqlite:///file"), dict(debug=True),
    dict(auth_per_minute=0)])
def test_unsafe_production(bad):
    ops.validate(config())
    with pytest.raises(RuntimeError):
        ops.validate(config(**bad))


@pytest.mark.asyncio
async def test_quota(monkeypatch):
    memory=create_async_engine("sqlite+aiosqlite://")
    monkeypatch.setattr(ops,"engine",memory)
    monkeypatch.setattr(ops,"settings",config(ai_daily_calls=1))
    async with memory.begin() as c:
        await c.exec_driver_sql("create table ai_calls(day date primary key, used int not null)")
    await ops.reserve_call()
    with pytest.raises(ops.HTTPException) as exc:
        await ops.reserve_call()
    assert exc.value.status_code==429
    monkeypatch.setattr(ops.settings,"ai_daily_calls",0)
    with pytest.raises(ops.HTTPException):
        await ops.reserve_call()
    await memory.dispose()
