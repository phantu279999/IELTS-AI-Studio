from __future__ import annotations

from functools import lru_cache
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.visuals import visual_fields
from app.auth.dependencies import get_optional_user
from app.models.entities import User
from app.models.entities import ExamTest,ExamSession
from app.schemas.tests import ExamTestDetail, ExamTestSummary, TestQuestionPublic
from app.seed import generate_demo_wav_bytes

router = APIRouter(prefix="/tests", tags=["tests"])


@lru_cache(maxsize=1)
def _cached_demo_wav() -> bytes:
    return generate_demo_wav_bytes()


def serialize_test_summary(test: ExamTest) -> ExamTestSummary:
    return ExamTestSummary(
        id=test.id,
        slug=test.slug,
        title=test.title,
        skill=test.skill,  # type: ignore[arg-type]
        test_format=test.test_format,  # type: ignore[arg-type]
        test_version=test.test_version,
        duration_minutes=test.duration_minutes,
        description=test.description,
        question_count=len(test.questions_json or []),
    )


def serialize_test_detail(test: ExamTest, include_key: bool = False) -> ExamTestDetail:
    raw_questions: list[dict[str, Any]] = list(test.questions_json or [])
    questions: list[TestQuestionPublic] = []
    for q in raw_questions:
        questions.append(
            TestQuestionPublic(
                id=q["question_id"],
                question_id=q["question_id"],
                question_number=q["question_number"],
                question_type=q["question_type"],
                prompt=q["prompt"],
                section=q.get("section"),
                instruction=q.get("instruction"),
                options=q.get("options"),
                max_words=q.get("max_words"),
                max_numbers=q.get("max_numbers"),
                accepted_answers=q.get("accepted_answers") if include_key else None,
                explanation_en=q.get("explanation_en") if include_key else None,
                explanation_vi=q.get("explanation_vi") if include_key else None,
            )
        )

    return ExamTestDetail(
        id=test.id,
        slug=test.slug,
        title=test.title,
        skill=test.skill,  # type: ignore[arg-type]
        test_format=test.test_format,  # type: ignore[arg-type]
        test_version=test.test_version,
        duration_minutes=test.duration_minutes,
        description=test.description,
        question_count=len(raw_questions),
        passage_title=test.passage_title,
        passage_content=test.passage_content,
        audio_url=test.audio_url,
        transcript=test.transcript if include_key else None,
        task1_chart_url=test.task1_chart_url,
        task1_prompt=test.task1_prompt,
        task1_min_words=test.task1_min_words,
        task2_prompt=test.task2_prompt,
        task2_min_words=test.task2_min_words,
        questions=questions,
    )


@router.get("", response_model=list[ExamTestSummary])
async def list_tests(
    skill: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[ExamTestSummary]:
    stmt = select(ExamTest).where(ExamTest.status == "published", ExamTest.visibility=="public").order_by(ExamTest.skill, ExamTest.title)
    if skill:
        stmt = stmt.where(ExamTest.skill == skill)
    result = await db.execute(stmt)
    tests = result.scalars().all()
    return [serialize_test_summary(t) for t in tests]


@router.get("/{test_id}", response_model=ExamTestDetail)
async def get_test(
    test_id: str,
    include_key: bool = Query(default=False),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> ExamTestDetail:
    stmt = select(ExamTest).where(or_(ExamTest.id == test_id, ExamTest.slug == test_id))
    result = await db.execute(stmt)
    test = result.scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Test not found")
    if test.visibility == "private" and not (current_user and (
        current_user.id == test.owner_id or current_user.is_staff or current_user.is_superuser
    )):
        raise HTTPException(403, "Tài liệu riêng tư.")
    if include_key and not (current_user and (current_user.id==test.owner_id or current_user.is_staff or current_user.is_superuser)):
        include_key=bool(current_user and await db.scalar(select(ExamSession.id).where(
            ExamSession.test_id==test.id,ExamSession.user_id==current_user.id,ExamSession.is_locked.is_(True)).limit(1)))
    return serialize_test_detail(test, include_key=include_key).model_copy(update=await visual_fields(db, test))


@router.get("/{test_id}/audio")
async def get_test_audio(
    test_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    stmt = select(ExamTest).where(or_(ExamTest.id == test_id, ExamTest.slug == test_id))
    result = await db.execute(stmt)
    test = result.scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Test not found")
    if test.skill != "listening":
        raise HTTPException(status_code=400, detail="Audio is only available for listening tests")

    wav_bytes = _cached_demo_wav()
    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Length": str(len(wav_bytes)),
            "Cache-Control": "public, max-age=3600",
        },
    )
