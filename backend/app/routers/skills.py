"""Staff-only Writing skill management. The newest revision is active."""
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, Path, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_admin
from app.database import get_db
from app.engines.skills import revisions
from app.models.entities import ExamSession, ScoringRun, WritingNote, utc_now
from app.config import settings

router = APIRouter(prefix="/admin/skills", tags=["skills"], dependencies=[Depends(require_admin)])
Number = Annotated[int, Path(ge=1, le=2)]


class Revision(BaseModel):
    text: str = Field(min_length=60, max_length=30000)
    previous: str


@router.get("/{number}")
async def get_skill(number: Number, db: AsyncSession = Depends(get_db)):
    result = await db.scalars(select(ScoringRun.evidence_json).join(
        ExamSession, ExamSession.id == ScoringRun.session_id).where(
        ExamSession.skill == "writing").order_by(ScoringRun.created_at.desc()).limit(100))
    counts = dict(prompt_token_count=0, cached_token_count=0, candidates_token_count=0, call_count=0)
    for evidence in result:
        usage = (evidence or {}).get("token_usage", {})
        for key in counts:
            counts[key] += usage.get(key, 0)
    return dict(versions=await revisions(db, number), usage=counts, provider=settings.llm_provider)


@router.post("/{number}")
async def publish_skill(number: Number, payload: Revision, db: AsyncSession = Depends(get_db)):
    current = (await revisions(db, number))[0]
    if current["version"] != payload.previous:
        raise HTTPException(409, "Đã có phiên bản mới. Vui lòng tải lại trang.")
    if len(payload.text.strip()) < 60:
        raise HTTPException(422, "Hướng dẫn quá ngắn.")
    key = uuid4().hex
    content = dict(version=f"writing-{number}-{key[:12]}", text=payload.text.strip(), date=utc_now().isoformat())
    db.add(WritingNote(key=key, kind=f"prompt{number}", content=content))
    await db.commit()
    return content
