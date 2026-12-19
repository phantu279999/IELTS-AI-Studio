from __future__ import annotations

import math

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_active_user
from app.database import get_db
from app.models.entities import ExamSession, ExamTest, ScoringRun, User
from app.schemas.me import (
    MeBandTrendPoint,
    MeHistoryItem,
    MeHistoryResponse,
    MeSkillAverages,
    MeStatsResponse,
)
from app.state_machine import ExamState

router = APIRouter(
    prefix="/me",
    tags=["me"],
    dependencies=[Depends(get_current_active_user)],
)

_COMPLETED_STATES = {ExamState.COMPLETED.value, ExamState.MANUAL_REVIEW.value}


async def _load_user_sessions_with_meta(
    db: AsyncSession,
    user_id: str,
) -> tuple[list[ExamSession], dict[str, ExamTest], dict[str, ScoringRun]]:
    sessions = (
        await db.execute(
            select(ExamSession)
            .where(ExamSession.user_id == user_id)
            .order_by(desc(ExamSession.created_at))
        )
    ).scalars().all()

    if not sessions:
        return [], {}, {}

    test_ids = {s.test_id for s in sessions}
    tests = (
        await db.execute(select(ExamTest).where(ExamTest.id.in_(test_ids)))
    ).scalars().all()
    test_by_id = {t.id: t for t in tests}

    session_ids = [s.id for s in sessions]
    runs = (
        await db.execute(
            select(ScoringRun)
            .where(ScoringRun.session_id.in_(session_ids))
            .order_by(desc(ScoringRun.created_at))
        )
    ).scalars().all()
    run_by_session: dict[str, ScoringRun] = {}
    for r in runs:
        if r.session_id not in run_by_session:
            run_by_session[r.session_id] = r

    return list(sessions), test_by_id, run_by_session


@router.get("/history", response_model=MeHistoryResponse)
async def get_my_history(
    skill: str | None = Query(default=None),
    status: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> MeHistoryResponse:
    sessions, test_by_id, run_by_session = await _load_user_sessions_with_meta(
        db, current_user.id
    )

    skill_filter = skill.strip().lower() if skill else None
    status_filter = status.strip().upper() if status else None

    filtered: list[ExamSession] = []
    for s in sessions:
        if skill_filter and s.skill.lower() != skill_filter:
            continue
        if status_filter and s.status.upper() != status_filter:
            continue
        filtered.append(s)

    total = len(filtered)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    offset = (page - 1) * page_size
    page_sessions = filtered[offset : offset + page_size]

    items: list[MeHistoryItem] = []
    for s in page_sessions:
        test = test_by_id.get(s.test_id)
        run = run_by_session.get(s.id)
        band = run.band_score if (run is not None and s.status in _COMPLETED_STATES) else None
        items.append(
            MeHistoryItem(
                id=s.id,
                test_id=s.test_id,
                test_title=test.title if test else "Unknown Test",
                skill=s.skill,  # type: ignore[arg-type]
                test_format=s.test_format,
                status=s.status,
                is_locked=s.is_locked,
                band_score=band,
                is_official=False,
                score_label=run.score_label if run else "AI Estimated Band Score",
                retry_count=s.retry_count or 0,
                next_retry_at=s.next_retry_at,
                started_at=s.started_at,
                submitted_at=s.submitted_at,
                created_at=s.created_at,
            )
        )

    return MeHistoryResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/stats", response_model=MeStatsResponse)
async def get_my_stats(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> MeStatsResponse:
    sessions, test_by_id, run_by_session = await _load_user_sessions_with_meta(
        db, current_user.id
    )

    total_sessions = len(sessions)
    completed_sessions = 0
    all_bands: list[float] = []
    by_skill: dict[str, list[float]] = {
        "reading": [],
        "listening": [],
        "writing": [],
        "speaking": [],
    }
    trend_points: list[MeBandTrendPoint] = []

    for s in sessions:
        if s.status in _COMPLETED_STATES:
            completed_sessions += 1
            run = run_by_session.get(s.id)
            if run is not None and run.band_score is not None and s.exam_mode!="learn" and not run.model_version.startswith("mock") and not (run.evidence_json or {}).get("simulation"):
                band = float(run.band_score)
                all_bands.append(band)
                if s.skill in by_skill:
                    by_skill[s.skill].append(band)
                test = test_by_id.get(s.test_id)
                trend_points.append(
                    MeBandTrendPoint(
                        session_id=s.id,
                        skill=s.skill,  # type: ignore[arg-type]
                        test_title=test.title if test else "Unknown Test",
                        band_score=band,
                        completed_at=s.submitted_at or run.created_at or s.created_at,
                    )
                )

    # Chronological order (oldest -> newest) for band trend chart
    trend_points.sort(key=lambda pt: pt.completed_at)

    def _avg(values: list[float]) -> float | None:
        if not values:
            return None
        return round(sum(values) / len(values), 2)

    return MeStatsResponse(
        total_sessions=total_sessions,
        completed_sessions=completed_sessions,
        average_overall_band=_avg(all_bands),
        skill_averages=MeSkillAverages(
            reading=_avg(by_skill["reading"]),
            listening=_avg(by_skill["listening"]),
            writing=_avg(by_skill["writing"]),
            speaking=_avg(by_skill["speaking"]),
        ),
        band_trend=trend_points,
    )
