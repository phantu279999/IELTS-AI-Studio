"""Production guardrails. No query strings, credentials or learner content in logs."""
import logging
import time
from datetime import datetime, timezone, timedelta

from fastapi import HTTPException
from sqlalchemy import text, select
from sqlalchemy.engine import make_url
from starlette.responses import JSONResponse

from app.config import settings
from app.database import engine, AsyncSessionLocal
from app.redis_client import redis_client

log = logging.getLogger("uvicorn.error")


def validate(s):
    if not s.production:
        return
    db = make_url(s.database_url)
    if (not db.drivername.startswith("postgresql") or len(db.password or "") < 20
        or len(s.jwt_secret_key) < 48 or s.jwt_secret_key.startswith("dev-")
        or len(s.default_admin_password) < 16 or s.debug
        or not s.cors_origins or any(not x.startswith("https://") or "*" in x for x in s.cors_origins)
        or s.ai_daily_calls < 0 or min(s.auth_per_minute, s.api_per_minute) < 1):
        raise RuntimeError("Unsafe production configuration. Check database, JWT, admin, HTTPS and limits.")


async def check_admin():
    from app.models.entities import User
    from app.auth.security import verify_password
    async with AsyncSessionLocal() as db:
        for password in await db.scalars(select(User.hashed_password).where(User.is_superuser, User.is_active)):
            if verify_password("Admin123456!", password):
                raise RuntimeError("Change the existing default admin password before production.")


def today():
    return datetime.now(timezone(timedelta(hours=7))).date()


async def reserve_call():
    if not settings.production:
        return
    limit = settings.ai_daily_calls
    if limit:
        async with engine.begin() as conn:
            used = await conn.scalar(text("""
                INSERT INTO ai_calls(day, used) VALUES (:day, 1)
                ON CONFLICT(day) DO UPDATE SET used=ai_calls.used+1
                WHERE ai_calls.used < :cap RETURNING used
            """), {"day": today(), "cap": limit})
            if used is not None:
                return
    raise HTTPException(429, "Đã hết lượt gọi AI trong ngày.")


async def ready():
    try:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1 FROM ai_calls LIMIT 1"))
        if not await redis_client.ping():
            raise RuntimeError()
    except Exception:
        return JSONResponse({"status":"unavailable"}, status_code=503)
    return {"status":"ready"}


async def guard(request, call_next):
    start = time.monotonic()
    path = request.url.path
    if path not in ("/api/v1/health", "/api/v1/ready") and request.method != "OPTIONS":
        auth = path.rstrip("/") in ("/api/v1/auth/login", "/api/v1/auth/register")
        limit = settings.auth_per_minute if auth else settings.api_per_minute
        ip = request.client.host if request.client else "unknown"
        try:
            count = await redis_client.hit(f"rate:{ip}:{int(auth)}")
        except Exception:
            return JSONResponse({"detail":"Tạm thời không thể kiểm tra hạn mức."},status_code=503)
        if count > limit:
            return JSONResponse({"detail":"Quá nhiều yêu cầu. Vui lòng thử lại sau."},
                                status_code=429, headers={"Retry-After":"60"})
    response = await call_next(request)
    ms = round((time.monotonic()-start)*1000)
    if response.status_code >= 500 or ms > 2000:
        log.warning("api method=%s route=%s status=%s ms=%s", request.method,
                    getattr(request.scope.get("route"),"path","unknown"),response.status_code,ms)
    return response
