from __future__ import annotations

import logging
import math
import re
import uuid
from typing import Any, Literal

logger = logging.getLogger(__name__)

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import and_, desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import (
    get_current_active_user,
    get_optional_user,
    require_admin,
)
from app.database import get_db
from app.engines.listening_tts import synthesize_listening_audio
from app.visuals import save_visual, visual_fields
from app.models.entities import (
    ExamSession,
    ExamTest,
    ScoringRun,
    SpeakingQuestion,
    SpeakingTest,
    User,
    utc_now,
)
from app.schemas.library import (
    AdminMaterialDetailResponse,
    AdminMaterialPatchRequest,
    AdminMaterialUpsertRequest,
    AdminReviewsResponse,
    AdminSpeakingQuestionInput,
    BulkImportResponse,
    CompletionStatus,
    GenerateListeningAudioRequest,
    GenerateListeningAudioResponse,
    LibraryFacets,
    LibraryMaterialItem,
    LibraryMaterialsResponse,
    PublishStatusRequest,
    ReviewApproveRequest,
    ReviewRejectRequest,
    UploadAudioResponse,
    UserMaterialPatchRequest,
    UserMaterialUpsertRequest,
)
from app.state_machine import ExamState
from app.storage.audio_storage import extension_for_mime, get_audio_storage, mime_for_filename

router = APIRouter(prefix="/library", tags=["library"])
admin_router = APIRouter(
    prefix="/admin/materials",
    tags=["admin-materials"],
    dependencies=[Depends(require_admin)],
)
my_materials_router = APIRouter(
    prefix="/my-materials",
    tags=["my-materials"],
    dependencies=[Depends(get_current_active_user)],
)
admin_reviews_router = APIRouter(
    prefix="/admin/reviews",
    tags=["admin-reviews"],
    dependencies=[Depends(require_admin)],
)

CEFR_RANK: dict[str, int] = {
    "A1": 1,
    "A2": 2,
    "B1": 3,
    "B2": 4,
    "C1": 5,
    "C2": 6,
}

_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(text: str) -> str:
    base = _SLUG_RE.sub("-", text.lower()).strip("-")[:80]
    return base or f"material-{uuid.uuid4().hex[:8]}"


async def _ensure_unique_slug(db: AsyncSession, desired: str) -> str:
    candidate = _slugify(desired)
    existing = (
        await db.execute(select(ExamTest.id).where(ExamTest.slug == candidate))
    ).scalar_one_or_none()
    if existing is None:
        return candidate
    return f"{candidate}-{uuid.uuid4().hex[:6]}"


async def _user_progress_map(
    db: AsyncSession, user_id: str
) -> dict[str, tuple[CompletionStatus, str | None, float | None]]:
    """Map test_id -> (completion_status, latest_session_id, latest_band_score)."""
    sessions = (
        await db.execute(
            select(ExamSession)
            .where(ExamSession.user_id == user_id)
            .order_by(desc(ExamSession.created_at))
        )
    ).scalars().all()

    if not sessions:
        return {}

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

    completed_states = {ExamState.COMPLETED.value, ExamState.MANUAL_REVIEW.value}
    progress: dict[str, tuple[CompletionStatus, str | None, float | None]] = {}

    for s in sessions:
        if s.test_id in progress:
            prev_status, prev_sid, prev_band = progress[s.test_id]
            if prev_status != "completed" and s.status in completed_states:
                run = run_by_session.get(s.id)
                progress[s.test_id] = (
                    "completed",
                    s.id,
                    run.band_score if run and not (s.skill == "writing" and run.model_version.startswith("mock")) else prev_band,
                )
            continue

        if s.status in completed_states:
            run = run_by_session.get(s.id)
            progress[s.test_id] = ("completed", s.id, run.band_score if run and not (s.skill == "writing" and run.model_version.startswith("mock")) else None)
        else:
            progress[s.test_id] = ("in_progress", s.id, None)

    return progress


def _serialize_library_item(
    test: ExamTest,
    progress_info: tuple[CompletionStatus, str | None, float | None] | None = None,
    owner_user: User | None = None,
    *,
    authenticated: bool = True,
) -> LibraryMaterialItem:
    completion_status: CompletionStatus | None = "not_started" if authenticated else None
    latest_session_id: str | None = None
    latest_band_score: float | None = None
    if authenticated and progress_info is not None:
        completion_status, latest_session_id, latest_band_score = progress_info

    owner_name: str | None = None
    owner_email: str | None = None
    if owner_user is not None:
        owner_name = (owner_user.full_name or "").strip() or owner_user.username
        owner_email = owner_user.email

    return LibraryMaterialItem(
        id=test.id,
        slug=test.slug,
        title=test.title,
        description=test.description,
        skill=test.skill,
        test_format=test.test_format,
        level=test.level,
        band_range=test.band_range,
        exam_type=test.exam_type,
        topic_tags=list(test.topic_tags_json or []),
        duration_minutes=test.duration_minutes,
        question_count=len(test.questions_json or []),
        status=test.status,
        owner_id=test.owner_id,
        owner_name=owner_name,
        owner_email=owner_email,
        visibility=test.visibility,  # type: ignore[arg-type]
        is_official=bool(test.is_official),
        review_status=test.review_status or "draft",  # type: ignore[arg-type]
        submitted_at=test.submitted_at,
        reviewed_at=test.reviewed_at,
        reviewed_by=test.reviewed_by,
        rejection_reason=test.rejection_reason,
        popularity_count=test.popularity_count,
        completion_status=completion_status,
        latest_session_id=latest_session_id,
        latest_band_score=latest_band_score,
        created_at=test.created_at,
    )


async def _serialize_material_detail(
    db: AsyncSession, test: ExamTest
) -> AdminMaterialDetailResponse:
    speaking_questions: list[AdminSpeakingQuestionInput] = []
    topic_theme: str | None = None
    instructions: str | None = None

    if test.skill == "speaking":
        st = (
            await db.execute(select(SpeakingTest).where(SpeakingTest.exam_test_id == test.id))
        ).scalar_one_or_none()
        if st is not None:
            topic_theme = st.topic_theme
            instructions = st.instructions
            qs = (
                await db.execute(
                    select(SpeakingQuestion)
                    .where(SpeakingQuestion.speaking_test_id == st.id)
                    .order_by(SpeakingQuestion.order_index)
                )
            ).scalars().all()
            speaking_questions = [
                AdminSpeakingQuestionInput(
                    id=q.id,
                    part=q.part,  # type: ignore[arg-type]
                    order_index=q.order_index,
                    prompt_text=q.prompt_text,
                    cue_card_title=q.cue_card_title,
                    cue_card_bullets=list(q.cue_card_bullets_json or []),
                    prep_seconds=q.prep_seconds,
                    max_speaking_seconds=q.max_speaking_seconds,
                    is_follow_up=q.is_follow_up,
                    sample_answer=q.sample_answer,
                )
                for q in qs
            ]

    base = _serialize_library_item(test)
    return AdminMaterialDetailResponse(
        **base.model_dump(),
        test_version=test.test_version,
        passage_title=test.passage_title,
        passage_content=test.passage_content,
        audio_url=test.audio_url,
        transcript=test.transcript,
        **await visual_fields(db, test),
        task1_min_words=test.task1_min_words,
        task2_min_words=test.task2_min_words,
        questions=list(test.questions_json or []),
        speaking_questions=speaking_questions,
        topic_theme=topic_theme,
        instructions=instructions,
    )


def _normalize_questions_payload(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for idx, q in enumerate(questions, start=1):
        item = dict(q)
        qid = item.get("question_id") or item.get("id") or f"q{idx}"
        item["question_id"] = qid
        item.setdefault("question_number", idx)
        item.setdefault("question_type", "fill_blank")
        item.setdefault("prompt", "")
        item.setdefault("accepted_answers", [])
        normalized.append(item)
    return normalized


async def _create_single_material(
    db: AsyncSession,
    payload: AdminMaterialUpsertRequest | UserMaterialUpsertRequest,
    *,
    owner_id: str | None = None,
    visibility: str | None = None,
    is_official: bool | None = None,
    status: str | None = None,
) -> ExamTest:
    slug = await _ensure_unique_slug(db, payload.slug or payload.title)

    questions_json = _normalize_questions_payload(payload.questions)
    if payload.skill == "speaking" and payload.speaking_questions:
        questions_json = [
            {
                "question_id": sq.id or f"sp-{idx}",
                "question_number": sq.order_index or idx,
                "question_type": f"speaking_part_{sq.part}",
                "prompt": sq.prompt_text,
                "section": f"Part {sq.part}",
            }
            for idx, sq in enumerate(payload.speaking_questions, start=1)
        ]

    resolved_owner_id = (
        owner_id
        if owner_id is not None
        else (payload.owner_id if isinstance(payload, AdminMaterialUpsertRequest) else None)
    )
    resolved_visibility = (
        visibility
        if visibility is not None
        else (payload.visibility if isinstance(payload, AdminMaterialUpsertRequest) else "private")
    )
    resolved_is_official = (
        is_official
        if is_official is not None
        else (payload.is_official if isinstance(payload, AdminMaterialUpsertRequest) else False)
    )
    resolved_status = (
        status
        if status is not None
        else (payload.status if isinstance(payload, AdminMaterialUpsertRequest) else "published")
    )
    resolved_popularity = (
        payload.popularity_count if isinstance(payload, AdminMaterialUpsertRequest) else 0
    )

    resolved_audio_url = (payload.audio_url or "").strip() or None
    if (
        payload.skill == "listening"
        and not resolved_audio_url
        and payload.transcript
        and len(payload.transcript.strip()) >= 2
    ):
        try:
            tts_result = await synthesize_listening_audio(payload.transcript)
            storage_session = (
                f"user_{resolved_owner_id}" if resolved_owner_id else "admin_uploads"
            )
            tts_filename = f"auto_tts_{uuid.uuid4().hex[:10]}{tts_result.extension}"
            stored_audio = await get_audio_storage().save(
                session_id=storage_session,
                filename=tts_filename,
                data=tts_result.audio_bytes,
                mime_type=tts_result.mime_type,
            )
            resolved_audio_url = stored_audio.audio_url
        except Exception as exc:
            logger.warning("Auto-TTS during listening material creation failed: %s", exc)

    test = ExamTest(
        slug=slug,
        title=payload.title,
        description=payload.description,
        skill=payload.skill,
        test_format=payload.test_format,
        test_version=payload.test_version,
        level=payload.level,
        band_range=payload.band_range,
        exam_type=payload.exam_type,
        topic_tags_json=list(payload.topic_tags),
        duration_minutes=payload.duration_minutes,
        status=resolved_status,
        owner_id=resolved_owner_id,
        visibility=resolved_visibility,
        is_official=resolved_is_official,
        popularity_count=resolved_popularity,
        passage_title=payload.passage_title,
        passage_content=payload.passage_content,
        audio_url=resolved_audio_url,
        transcript=payload.transcript,
        task1_prompt=payload.task1_prompt,
        task1_min_words=payload.task1_min_words,
        task2_prompt=payload.task2_prompt,
        task2_min_words=payload.task2_min_words,
        questions_json=questions_json,
    )
    db.add(test)
    await db.flush()
    await save_visual(db, test, payload.task1_charts, payload.task1_chart_type, payload.task1_chart_url)

    if payload.skill == "speaking":
        st = SpeakingTest(
            exam_test_id=test.id,
            title=payload.title,
            topic_theme=payload.topic_theme or ", ".join(payload.topic_tags) or "General",
            instructions=payload.instructions
            or "Complete the microphone check, then answer each question clearly in English.",
        )
        db.add(st)
        await db.flush()

        for idx, sq in enumerate(payload.speaking_questions, start=1):
            db.add(
                SpeakingQuestion(
                    speaking_test_id=st.id,
                    part=sq.part,
                    order_index=sq.order_index or idx,
                    prompt_text=sq.prompt_text,
                    cue_card_title=sq.cue_card_title,
                    cue_card_bullets_json=list(sq.cue_card_bullets),
                    prep_seconds=sq.prep_seconds,
                    max_speaking_seconds=sq.max_speaking_seconds,
                    is_follow_up=sq.is_follow_up,
                    sample_answer=sq.sample_answer,
                )
            )

    return test


async def _apply_material_patch(
    db: AsyncSession, test: ExamTest, data: dict[str, Any]
) -> None:
    if test.skill == "writing" and {"task1_charts", "task1_chart_url", "task1_chart_type", "task1_prompt", "task2_prompt"} & data.keys():
        # Preserve the last known version for sessions created before 10.1.
        from app.visuals import snapshot
        previous = await db.scalars(select(ExamSession).where(
            ExamSession.test_id == test.id, ExamSession.writing_snapshot.is_(None)))
        for session in previous:
            session.writing_snapshot = snapshot(test)
        await db.flush()
    if {"task1_charts", "task1_chart_url", "task1_chart_type"} & data.keys():
        sources = data.pop("task1_charts", None)
        await save_visual(db, test, sources, data.pop("task1_chart_type", None),
                          data.pop("task1_chart_url", None if sources else test.task1_chart_url))
    if "topic_tags" in data:
        test.topic_tags_json = list(data.pop("topic_tags") or [])
    if "questions" in data and data["questions"] is not None:
        test.questions_json = _normalize_questions_payload(data.pop("questions"))
    else:
        data.pop("questions", None)

    speaking_questions = data.pop("speaking_questions", None)
    topic_theme = data.pop("topic_theme", None)
    instructions = data.pop("instructions", None)

    for field, value in data.items():
        setattr(test, field, value)

    if test.skill == "speaking" and (
        speaking_questions is not None or topic_theme is not None or instructions is not None
    ):
        st = (
            await db.execute(select(SpeakingTest).where(SpeakingTest.exam_test_id == test.id))
        ).scalar_one_or_none()
        if st is None:
            st = SpeakingTest(
                exam_test_id=test.id,
                title=test.title,
                topic_theme=topic_theme or "General",
                instructions=instructions or "",
            )
            db.add(st)
            await db.flush()
        else:
            st.title = test.title
            if topic_theme is not None:
                st.topic_theme = topic_theme
            if instructions is not None:
                st.instructions = instructions

        if speaking_questions is not None:
            old_qs = (
                await db.execute(
                    select(SpeakingQuestion).where(SpeakingQuestion.speaking_test_id == st.id)
                )
            ).scalars().all()
            for oq in old_qs:
                await db.delete(oq)
            await db.flush()

            summary_qs: list[dict[str, Any]] = []
            for idx, sq_raw in enumerate(speaking_questions, start=1):
                sq = (
                    sq_raw
                    if isinstance(sq_raw, AdminSpeakingQuestionInput)
                    else AdminSpeakingQuestionInput.model_validate(sq_raw)
                )
                new_q = SpeakingQuestion(
                    speaking_test_id=st.id,
                    part=sq.part,
                    order_index=sq.order_index or idx,
                    prompt_text=sq.prompt_text,
                    cue_card_title=sq.cue_card_title,
                    cue_card_bullets_json=list(sq.cue_card_bullets),
                    prep_seconds=sq.prep_seconds,
                    max_speaking_seconds=sq.max_speaking_seconds,
                    is_follow_up=sq.is_follow_up,
                    sample_answer=sq.sample_answer,
                )
                db.add(new_q)
                await db.flush()
                summary_qs.append(
                    {
                        "question_id": new_q.id,
                        "question_number": new_q.order_index,
                        "question_type": f"speaking_part_{new_q.part}",
                        "prompt": new_q.prompt_text,
                        "section": f"Part {new_q.part}",
                    }
                )
            test.questions_json = summary_qs


async def _delete_material_record(db: AsyncSession, test: ExamTest) -> dict[str, Any]:
    deleted_id = test.id
    # Remove linked SpeakingTest first if present (SQLite FK cascade compatibility)
    st = (
        await db.execute(select(SpeakingTest).where(SpeakingTest.exam_test_id == test.id))
    ).scalar_one_or_none()
    if st is not None:
        await db.delete(st)

    await db.delete(test)
    await db.commit()
    return {"deleted": True, "id": deleted_id}


# ---------------------------------------------------------------------------
# Public Library Endpoints (/api/v1/library)
# ---------------------------------------------------------------------------


@router.get("/materials", response_model=LibraryMaterialsResponse)
async def list_library_materials(
    scope: Literal["all", "official", "mine"] = Query(default="all"),
    q: str | None = Query(default=None),
    skill: str | None = Query(default=None),
    level: str | None = Query(default=None),
    exam_type: str | None = Query(default=None),
    topic: str | None = Query(default=None),
    completion_status: str | None = Query(default=None),
    user_id: str = Query(default="demo-user"),
    sort: str = Query(default="newest"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=9, ge=1, le=50),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialsResponse:
    public_published = and_(
        ExamTest.visibility == "public",
        ExamTest.status == "published",
    )

    if current_user is None:
        if scope == "mine":
            visible_tests: list[ExamTest] = []
        elif scope == "official":
            visible_tests = list(
                (
                    await db.execute(
                        select(ExamTest).where(
                            and_(public_published, ExamTest.is_official.is_(True))
                        )
                    )
                )
                .scalars()
                .all()
            )
        else:
            visible_tests = list(
                (await db.execute(select(ExamTest).where(public_published))).scalars().all()
            )
    else:
        if scope == "official":
            visible_tests = list(
                (
                    await db.execute(
                        select(ExamTest).where(
                            and_(public_published, ExamTest.is_official.is_(True))
                        )
                    )
                )
                .scalars()
                .all()
            )
        elif scope == "mine":
            visible_tests = list(
                (
                    await db.execute(
                        select(ExamTest).where(ExamTest.owner_id == current_user.id)
                    )
                )
                .scalars()
                .all()
            )
        else:  # scope == "all"
            visible_tests = list(
                (
                    await db.execute(
                        select(ExamTest).where(
                            or_(public_published, ExamTest.owner_id == current_user.id)
                        )
                    )
                )
                .scalars()
                .all()
            )

    # Build facets across visible materials for this scope
    skill_facets: dict[str, int] = {}
    level_facets: dict[str, int] = {}
    exam_type_facets: dict[str, int] = {}
    topic_facets: dict[str, int] = {}

    for t in visible_tests:
        skill_facets[t.skill] = skill_facets.get(t.skill, 0) + 1
        level_facets[t.level] = level_facets.get(t.level, 0) + 1
        exam_type_facets[t.exam_type] = exam_type_facets.get(t.exam_type, 0) + 1
        for tag in t.topic_tags_json or []:
            topic_facets[tag] = topic_facets.get(tag, 0) + 1

    is_authenticated = current_user is not None
    progress_map = await _user_progress_map(db, current_user.id) if current_user is not None else {}

    # Filter in Python cleanly for cross-dialect JSON tag + multi-facet support
    q_lower = q.strip().lower() if q else None
    skill_lower = skill.strip().lower() if skill else None
    level_lower = level.strip().lower() if level else None
    exam_type_lower = exam_type.strip().lower() if exam_type else None
    topic_lower = topic.strip().lower() if topic else None
    comp_lower = completion_status.strip().lower() if completion_status else None

    filtered: list[tuple[ExamTest, LibraryMaterialItem]] = []
    for t in visible_tests:
        item = _serialize_library_item(
            t,
            progress_map.get(t.id) if is_authenticated else None,
            authenticated=is_authenticated,
        )
        if q_lower:
            haystack = " ".join(
                [t.title, t.description, t.exam_type, t.level, *(t.topic_tags_json or [])]
            ).lower()
            if q_lower not in haystack:
                continue
        if skill_lower and t.skill.lower() != skill_lower:
            continue
        if level_lower and (
            t.level.lower() != level_lower and t.band_range.lower() != level_lower
        ):
            continue
        if exam_type_lower and t.exam_type.lower() != exam_type_lower:
            continue
        if topic_lower and not any(tag.lower() == topic_lower for tag in (t.topic_tags_json or [])):
            continue
        if comp_lower and (item.completion_status or "").lower() != comp_lower:
            continue
        filtered.append((t, item))

    # Sort
    if sort == "popular":
        filtered.sort(key=lambda pair: (-pair[0].popularity_count, pair[0].title.lower()))
    elif sort == "difficulty_asc":
        filtered.sort(
            key=lambda pair: (CEFR_RANK.get(pair[0].level.upper(), 4), pair[0].title.lower())
        )
    elif sort == "difficulty_desc":
        filtered.sort(
            key=lambda pair: (-CEFR_RANK.get(pair[0].level.upper(), 4), pair[0].title.lower())
        )
    else:  # newest
        filtered.sort(key=lambda pair: pair[0].created_at, reverse=True)

    total = len(filtered)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    offset = (page - 1) * page_size
    page_items = [item for _, item in filtered[offset : offset + page_size]]

    return LibraryMaterialsResponse(
        items=page_items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        facets=LibraryFacets(
            skill=skill_facets,
            level=level_facets,
            exam_type=exam_type_facets,
            topic=topic_facets,
        ),
    )


@router.get("/materials/{material_id}", response_model=AdminMaterialDetailResponse)
async def get_library_material(
    material_id: str,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")

    if test.visibility == "private":
        if current_user is None:
            raise HTTPException(
                status_code=401,
                detail="Authentication required to access private material",
            )
        if not (
            test.owner_id == current_user.id
            or current_user.is_staff
            or current_user.is_superuser
        ):
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to access this private material",
            )

    return await _serialize_material_detail(db, test)


# ---------------------------------------------------------------------------
# User-Owned Private Materials Endpoints (/api/v1/my-materials)
# ---------------------------------------------------------------------------


@my_materials_router.get("", response_model=list[LibraryMaterialItem])
async def list_my_materials(
    q: str | None = Query(default=None),
    skill: str | None = Query(default=None),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[LibraryMaterialItem]:
    tests = (
        await db.execute(
            select(ExamTest)
            .where(ExamTest.owner_id == current_user.id)
            .order_by(desc(ExamTest.created_at))
        )
    ).scalars().all()

    progress_map = await _user_progress_map(db, current_user.id)
    q_lower = q.strip().lower() if q else None
    skill_lower = skill.strip().lower() if skill else None

    result: list[LibraryMaterialItem] = []
    for t in tests:
        if q_lower:
            haystack = " ".join(
                [t.title, t.description, t.slug, *(t.topic_tags_json or [])]
            ).lower()
            if q_lower not in haystack:
                continue
        if skill_lower and t.skill.lower() != skill_lower:
            continue
        result.append(_serialize_library_item(t, progress_map.get(t.id)))
    return result


@my_materials_router.post("/import-json", response_model=BulkImportResponse, status_code=201)
async def import_my_materials_json(
    payload: dict[str, Any] = Body(...),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> BulkImportResponse:
    raw_items: list[dict[str, Any]]
    if "materials" in payload and isinstance(payload["materials"], list):
        raw_items = payload["materials"]
    else:
        raw_items = [payload]

    if not raw_items:
        raise HTTPException(status_code=400, detail="No materials provided for import")

    created_tests: list[ExamTest] = []
    for idx, raw in enumerate(raw_items):
        try:
            validated = UserMaterialUpsertRequest.model_validate(raw)
        except Exception as exc:
            raise HTTPException(
                status_code=422, detail=f"Validation error at item {idx}: {exc}"
            ) from exc
        created = await _create_single_material(
            db,
            validated,
            owner_id=current_user.id,
            visibility="private",
            is_official=False,
            status="published",
        )
        created_tests.append(created)

    await db.commit()
    for t in created_tests:
        await db.refresh(t)

    return BulkImportResponse(
        created_count=len(created_tests),
        items=[_serialize_library_item(t) for t in created_tests],
    )


@my_materials_router.post("/upload-audio", response_model=UploadAudioResponse)
async def upload_my_audio(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_active_user),
) -> UploadAudioResponse:
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty")

    mime_type = file.content_type or mime_for_filename(file.filename or "audio.mp3")
    ext = extension_for_mime(mime_type)
    filename = f"user_{uuid.uuid4().hex[:10]}{ext}"

    storage = get_audio_storage()
    stored = await storage.save(
        session_id=f"user_{current_user.id}",
        filename=filename,
        data=audio_bytes,
        mime_type=mime_type,
    )
    return UploadAudioResponse(audio_url=stored.audio_url, filename=stored.filename)


@my_materials_router.post("/generate-audio", response_model=GenerateListeningAudioResponse)
async def generate_my_audio(
    payload: GenerateListeningAudioRequest,
    current_user: User = Depends(get_current_active_user),
) -> GenerateListeningAudioResponse:
    try:
        result = await synthesize_listening_audio(
            text=payload.text,
            voice=payload.voice,
            rate=payload.rate,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    filename = f"user_tts_{uuid.uuid4().hex[:10]}{result.extension}"
    storage = get_audio_storage()
    stored = await storage.save(
        session_id=f"user_{current_user.id}",
        filename=filename,
        data=result.audio_bytes,
        mime_type=result.mime_type,
    )
    return GenerateListeningAudioResponse(
        audio_url=stored.audio_url,
        filename=stored.filename,
        engine=result.engine,
        voice=result.voice,
    )


@my_materials_router.get("/{material_id}", response_model=AdminMaterialDetailResponse)
async def get_my_material(
    material_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not own this material")
    return await _serialize_material_detail(db, test)


@my_materials_router.post("", response_model=AdminMaterialDetailResponse, status_code=201)
async def create_my_material(
    payload: UserMaterialUpsertRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = await _create_single_material(
        db,
        payload,
        owner_id=current_user.id,
        visibility="private",
        is_official=False,
        status="published",
    )
    await db.commit()
    await db.refresh(test)
    return await _serialize_material_detail(db, test)


@my_materials_router.patch("/{material_id}", response_model=AdminMaterialDetailResponse)
async def update_my_material(
    material_id: str,
    payload: UserMaterialPatchRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not own this material")
    if test.review_status == "pending_review":
        raise HTTPException(
            status_code=409,
            detail="Material is pending review. Withdraw your review request before editing.",
        )

    was_approved = test.review_status == "approved"
    data = payload.model_dump(exclude_unset=True)
    await _apply_material_patch(db, test, data)

    # Strictly enforce private/non-official ownership invariants
    test.owner_id = current_user.id
    test.visibility = "private"
    test.is_official = False

    if was_approved:
        test.review_status = "draft"
        test.submitted_at = None
        test.reviewed_at = None
        test.reviewed_by = None
        test.rejection_reason = None

    await db.commit()
    await db.refresh(test)
    return await _serialize_material_detail(db, test)


@my_materials_router.delete("/{material_id}")
async def delete_my_material(
    material_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not own this material")
    if test.review_status == "pending_review":
        raise HTTPException(
            status_code=409,
            detail="Material is pending review. Withdraw your review request before deleting.",
        )

    return await _delete_material_record(db, test)


async def _validate_material_ready_for_review(db: AsyncSession, test: ExamTest) -> None:
    if not (test.title or "").strip():
        raise HTTPException(status_code=422, detail="Material title is required before review.")
    if test.skill not in {"reading", "listening", "writing", "speaking", "full_test"}:
        raise HTTPException(status_code=422, detail="Material skill is invalid.")
    if not (test.level or "").strip():
        raise HTTPException(status_code=422, detail="Material level is required before review.")

    if test.skill in {"reading", "listening", "full_test"}:
        if len(test.questions_json or []) < 1:
            raise HTTPException(
                status_code=422,
                detail="Material must include at least 1 question before submitting for review.",
            )
    elif test.skill == "writing":
        if not ((test.task1_prompt or "").strip() or (test.task2_prompt or "").strip()):
            raise HTTPException(
                status_code=422,
                detail="Writing material must include at least one task prompt before review.",
            )
    elif test.skill == "speaking":
        st = (
            await db.execute(select(SpeakingTest).where(SpeakingTest.exam_test_id == test.id))
        ).scalar_one_or_none()
        q_count = 0
        if st is not None:
            q_count = len(
                (
                    await db.execute(
                        select(SpeakingQuestion.id).where(
                            SpeakingQuestion.speaking_test_id == st.id
                        )
                    )
                ).scalars().all()
            )
        if q_count < 1 and len(test.questions_json or []) < 1:
            raise HTTPException(
                status_code=422,
                detail="Speaking material must include at least 1 question before review.",
            )


@my_materials_router.post("/{material_id}/submit-review", response_model=LibraryMaterialItem)
async def submit_material_for_review(
    material_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialItem:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not own this material")
    if test.review_status not in ("draft", "rejected"):
        raise HTTPException(
            status_code=409,
            detail=f"Cannot submit material for review from status '{test.review_status}'.",
        )

    await _validate_material_ready_for_review(db, test)

    test.review_status = "pending_review"
    test.submitted_at = utc_now()
    test.rejection_reason = None
    await db.commit()
    await db.refresh(test)
    return _serialize_library_item(test, owner_user=current_user)


@my_materials_router.post("/{material_id}/withdraw-review", response_model=LibraryMaterialItem)
async def withdraw_material_review(
    material_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialItem:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="You do not own this material")
    if test.review_status != "pending_review":
        raise HTTPException(
            status_code=409,
            detail=f"Only materials in 'pending_review' can be withdrawn (current: '{test.review_status}').",
        )

    test.review_status = "draft"
    test.submitted_at = None
    await db.commit()
    await db.refresh(test)
    return _serialize_library_item(test, owner_user=current_user)


# ---------------------------------------------------------------------------
# Admin Material Management Endpoints (/api/v1/admin/materials)
# ---------------------------------------------------------------------------


@admin_router.get("", response_model=list[LibraryMaterialItem])
async def list_admin_materials(
    q: str | None = Query(default=None),
    skill: str | None = Query(default=None),
    status: str | None = Query(default=None),
    exam_type: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[LibraryMaterialItem]:
    tests = (
        await db.execute(select(ExamTest).order_by(desc(ExamTest.created_at)))
    ).scalars().all()

    q_lower = q.strip().lower() if q else None
    skill_lower = skill.strip().lower() if skill else None
    status_lower = status.strip().lower() if status else None
    exam_type_lower = exam_type.strip().lower() if exam_type else None

    result: list[LibraryMaterialItem] = []
    for t in tests:
        if q_lower:
            haystack = " ".join(
                [t.title, t.description, t.slug, *(t.topic_tags_json or [])]
            ).lower()
            if q_lower not in haystack:
                continue
        if skill_lower and t.skill.lower() != skill_lower:
            continue
        if status_lower and t.status.lower() != status_lower:
            continue
        if exam_type_lower and t.exam_type.lower() != exam_type_lower:
            continue
        result.append(_serialize_library_item(t))
    return result


@admin_router.post("/import-json", response_model=BulkImportResponse, status_code=201)
async def import_admin_materials_json(
    payload: dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_db),
) -> BulkImportResponse:
    raw_items: list[dict[str, Any]]
    if "materials" in payload and isinstance(payload["materials"], list):
        raw_items = payload["materials"]
    else:
        raw_items = [payload]

    if not raw_items:
        raise HTTPException(status_code=400, detail="No materials provided for import")

    created_tests: list[ExamTest] = []
    for idx, raw in enumerate(raw_items):
        try:
            validated = AdminMaterialUpsertRequest.model_validate(raw)
        except Exception as exc:
            raise HTTPException(
                status_code=422, detail=f"Validation error at item {idx}: {exc}"
            ) from exc
        created = await _create_single_material(db, validated)
        created_tests.append(created)

    await db.commit()
    for t in created_tests:
        await db.refresh(t)

    return BulkImportResponse(
        created_count=len(created_tests),
        items=[_serialize_library_item(t) for t in created_tests],
    )


@admin_router.post("/upload-audio", response_model=UploadAudioResponse)
async def upload_admin_audio(
    file: UploadFile = File(...),
) -> UploadAudioResponse:
    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty")

    mime_type = file.content_type or mime_for_filename(file.filename or "audio.mp3")
    ext = extension_for_mime(mime_type)
    filename = f"admin_{uuid.uuid4().hex[:10]}{ext}"

    storage = get_audio_storage()
    stored = await storage.save(
        session_id="admin_uploads",
        filename=filename,
        data=audio_bytes,
        mime_type=mime_type,
    )
    return UploadAudioResponse(audio_url=stored.audio_url, filename=stored.filename)


@admin_router.post("/generate-audio", response_model=GenerateListeningAudioResponse)
async def generate_admin_audio(
    payload: GenerateListeningAudioRequest,
) -> GenerateListeningAudioResponse:
    try:
        result = await synthesize_listening_audio(
            text=payload.text,
            voice=payload.voice,
            rate=payload.rate,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    filename = f"admin_tts_{uuid.uuid4().hex[:10]}{result.extension}"
    storage = get_audio_storage()
    stored = await storage.save(
        session_id="admin_uploads",
        filename=filename,
        data=result.audio_bytes,
        mime_type=result.mime_type,
    )
    return GenerateListeningAudioResponse(
        audio_url=stored.audio_url,
        filename=stored.filename,
        engine=result.engine,
        voice=result.voice,
    )


@admin_router.get("/{material_id}", response_model=AdminMaterialDetailResponse)
async def get_admin_material(
    material_id: str,
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    return await _serialize_material_detail(db, test)


@admin_router.post("", response_model=AdminMaterialDetailResponse, status_code=201)
async def create_admin_material(
    payload: AdminMaterialUpsertRequest,
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = await _create_single_material(db, payload)
    await db.commit()
    await db.refresh(test)
    return await _serialize_material_detail(db, test)


@admin_router.patch("/{material_id}", response_model=AdminMaterialDetailResponse)
async def update_admin_material(
    material_id: str,
    payload: AdminMaterialPatchRequest,
    db: AsyncSession = Depends(get_db),
) -> AdminMaterialDetailResponse:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")

    data = payload.model_dump(exclude_unset=True)
    await _apply_material_patch(db, test, data)

    await db.commit()
    await db.refresh(test)
    return await _serialize_material_detail(db, test)


@admin_router.post("/{material_id}/publish", response_model=LibraryMaterialItem)
async def toggle_material_publish(
    material_id: str,
    payload: PublishStatusRequest,
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialItem:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")

    test.status = payload.status
    await db.commit()
    await db.refresh(test)
    return _serialize_library_item(test)


@admin_router.delete("/{material_id}")
async def delete_admin_material(
    material_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")

    return await _delete_material_record(db, test)


# ---------------------------------------------------------------------------
# Admin Review Queue Endpoints (/api/v1/admin/reviews)
# ---------------------------------------------------------------------------


@admin_reviews_router.get("", response_model=AdminReviewsResponse)
async def list_admin_reviews(
    skill: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
) -> AdminReviewsResponse:
    stmt = (
        select(ExamTest)
        .where(ExamTest.review_status == "pending_review")
        .order_by(ExamTest.submitted_at.asc(), ExamTest.created_at.asc())
    )
    if skill:
        stmt = stmt.where(ExamTest.skill == skill.strip().lower())

    pending_tests = (await db.execute(stmt)).scalars().all()
    total = len(pending_tests)
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    offset = (page - 1) * page_size
    page_tests = pending_tests[offset : offset + page_size]

    owner_ids = {t.owner_id for t in page_tests if t.owner_id}
    owners_by_id: dict[str, User] = {}
    if owner_ids:
        owner_rows = (
            await db.execute(select(User).where(User.id.in_(owner_ids)))
        ).scalars().all()
        owners_by_id = {u.id: u for u in owner_rows}

    items = [
        _serialize_library_item(t, owner_user=owners_by_id.get(t.owner_id or ""))
        for t in page_tests
    ]
    return AdminReviewsResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@admin_reviews_router.post("/{material_id}/approve", response_model=LibraryMaterialItem)
async def approve_admin_review(
    material_id: str,
    payload: ReviewApproveRequest | None = Body(default=None),
    current_admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialItem:
    body = payload or ReviewApproveRequest()
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.review_status != "pending_review":
        raise HTTPException(
            status_code=409,
            detail=f"Material is not pending review (current: '{test.review_status}').",
        )

    test.review_status = "approved"
    test.visibility = "public"
    test.status = "published"
    test.is_official = bool(body.is_official)
    test.reviewed_by = current_admin.id
    test.reviewed_at = utc_now()
    test.rejection_reason = None

    await db.commit()
    await db.refresh(test)
    owner = await db.get(User, test.owner_id) if test.owner_id else None
    return _serialize_library_item(test, owner_user=owner)


@admin_reviews_router.post("/{material_id}/reject", response_model=LibraryMaterialItem)
async def reject_admin_review(
    material_id: str,
    payload: ReviewRejectRequest,
    current_admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> LibraryMaterialItem:
    test = (
        await db.execute(
            select(ExamTest).where(or_(ExamTest.id == material_id, ExamTest.slug == material_id))
        )
    ).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Material not found")
    if test.review_status != "pending_review":
        raise HTTPException(
            status_code=409,
            detail=f"Material is not pending review (current: '{test.review_status}').",
        )

    test.review_status = "rejected"
    test.visibility = "private"
    test.reviewed_by = current_admin.id
    test.reviewed_at = utc_now()
    test.rejection_reason = payload.reason

    await db.commit()
    await db.refresh(test)
    owner = await db.get(User, test.owner_id) if test.owner_id else None
    return _serialize_library_item(test, owner_user=owner)
