from __future__ import annotations

from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "ielts-api"}


@router.get("/ready")
async def readiness():
    from app.production import ready
    from app.config import settings
    return await ready() if settings.production else await health_check()
