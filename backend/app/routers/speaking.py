from __future__ import annotations

import json
import logging
import time
from datetime import datetime
from typing import Any

from app.workers.deadlines import editable
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Response,
    UploadFile,
)
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_active_user
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.engines.audio_quality import AudioQualityAnalyzer, AudioQualityMetrics
from app.engines.llm_base import (
    AllLLMProvidersUnavailableError,
    LLMProvider,
    LLMRetryExhaustedError,
    ProviderTransientError,
)
from app.engines.pronunciation_provider import (
    AzurePronunciationProvider,
    MockPronunciationProvider,
    PronunciationProvider,
)
from app.engines.provider_factory import build_llm_provider, build_stt_provider
from app.engines.speaking_pipeline import SpeakingAnswerInput, SpeakingScoringPipeline
from app.engines.stt_provider import STTProvider
from app.models.entities import (
    ExamSession,
    ExamTest,
    ScoringRun,
    SpeakingAnswer,
    SpeakingQuestion,
    SpeakingTest,
    User,
)
from app.routers.sessions import (
    _assert_session_access,
    serialize_scoring_run,
    serialize_session,
)
from app.schemas.speaking import (
    SpeakingAnswerResponse,
    SpeakingQuestionPublic,
    SpeakingSessionDetailResponse,
    SpeakingTestPublic,
)
from app.state_machine import (
    ExamState,
    clear_retry_metadata,
    handle_transient_scoring_failure,
    transition_session,
)
from app.storage.audio_storage import (
    extension_for_mime,
    get_audio_storage,
    mime_for_filename,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/speaking", tags=["speaking"])


def _build_llm_provider() -> LLMProvider:
    return build_llm_provider(settings)


def _build_stt_provider() -> STTProvider:
    return build_stt_provider(settings)


def _build_pronunciation_provider() -> PronunciationProvider:
    provider = settings.pronunciation_provider.lower()
    if provider == "azure" and settings.azure_speech_key:
        return AzurePronunciationProvider(
            subscription_key=settings.azure_speech_key,
            region=settings.azure_speech_region,
        )
    return MockPronunciationProvider()


def _parse_iso_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        cleaned = value.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        return datetime.fromisoformat(cleaned)
    except ValueError:
        return None


def _serialize_speaking_test(
    speaking_test: SpeakingTest, questions: list[SpeakingQuestion]
) -> SpeakingTestPublic:
    return SpeakingTestPublic(
        id=speaking_test.id,
        exam_test_id=speaking_test.exam_test_id,
        title=speaking_test.title,
        topic_theme=speaking_test.topic_theme,
        instructions=speaking_test.instructions,
        questions=[
            SpeakingQuestionPublic(
                id=q.id,
                part=q.part,  # type: ignore[arg-type]
                order_index=q.order_index,
                prompt_text=q.prompt_text,
                cue_card_title=q.cue_card_title,
                cue_card_bullets=list(q.cue_card_bullets_json or []),
                prep_seconds=q.prep_seconds,
                max_speaking_seconds=q.max_speaking_seconds,
                is_follow_up=q.is_follow_up,
            )
            for q in questions
        ],
    )


def _serialize_speaking_answer(ans: SpeakingAnswer) -> SpeakingAnswerResponse:
    return SpeakingAnswerResponse(
        id=ans.id,
        session_id=ans.session_id,
        question_id=ans.question_id,
        part=ans.part,  # type: ignore[arg-type]
        audio_url=ans.audio_url,
        mime_type=ans.mime_type,
        started_at=ans.started_at,
        ended_at=ans.ended_at,
        prep_duration_sec=ans.prep_duration_sec,
        speaking_duration_sec=ans.speaking_duration_sec,
        replay_count=ans.replay_count,
        disconnect_events=list(ans.disconnect_events_json or []),
    )


async def _load_speaking_context(
    db: AsyncSession, session_id: str
) -> tuple[ExamSession, SpeakingTest, list[SpeakingQuestion], list[SpeakingAnswer]]:
    session = await db.get(ExamSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.skill != "speaking":
        raise HTTPException(status_code=400, detail="Session is not a speaking session")

    speaking_test = (
        await db.execute(
            select(SpeakingTest).where(SpeakingTest.exam_test_id == session.test_id)
        )
    ).scalar_one_or_none()
    if speaking_test is None:
        raise HTTPException(status_code=404, detail="Speaking test configuration not found")

    questions = (
        await db.execute(
            select(SpeakingQuestion)
            .where(SpeakingQuestion.speaking_test_id == speaking_test.id)
            .order_by(SpeakingQuestion.order_index)
        )
    ).scalars().all()

    answers = (
        await db.execute(
            select(SpeakingAnswer).where(SpeakingAnswer.session_id == session.id)
        )
    ).scalars().all()

    return session, speaking_test, list(questions), list(answers)


async def _build_speaking_detail_response(
    db: AsyncSession, session_id: str
) -> SpeakingSessionDetailResponse:
    session, speaking_test, questions, answers = await _load_speaking_context(db, session_id)
    latest_run = (
        await db.execute(
            select(ScoringRun)
            .where(ScoringRun.session_id == session.id)
            .order_by(desc(ScoringRun.created_at))
            .limit(1)
        )
    ).scalar_one_or_none()

    return SpeakingSessionDetailResponse(
        session=serialize_session(session),
        speaking_test=_serialize_speaking_test(speaking_test, questions),
        answers=[_serialize_speaking_answer(a) for a in answers],
        scoring_run=serialize_scoring_run(latest_run) if latest_run else None,
        result=dict(latest_run.result_json) if latest_run else None,
    )


async def _execute_speaking_scoring(db: AsyncSession, session_id: str) -> None:
    """Execute PREPROCESSING -> SCORING -> QUALITY_CHECK -> COMPLETED|MANUAL_REVIEW|FAILED."""
    session = await db.get(ExamSession, session_id)
    if session is None:
        return
    exam_test = await db.get(ExamTest, session.test_id)
    test_version = exam_test.test_version if exam_test else "v1.0.0"

    start_ts = time.perf_counter()

    try:
        transition_session(session, ExamState.SCORING, note="Running Speaking AI scoring pipeline")
        await db.commit()

        speaking_test = (
            await db.execute(
                select(SpeakingTest).where(SpeakingTest.exam_test_id == session.test_id)
            )
        ).scalar_one_or_none()
        questions = (
            await db.execute(
                select(SpeakingQuestion)
                .where(
                    SpeakingQuestion.speaking_test_id
                    == (speaking_test.id if speaking_test else "")
                )
                .order_by(SpeakingQuestion.order_index)
            )
        ).scalars().all()
        question_by_id = {q.id: q for q in questions}

        answers = (
            await db.execute(
                select(SpeakingAnswer).where(SpeakingAnswer.session_id == session.id)
            )
        ).scalars().all()

        storage = get_audio_storage()
        answer_inputs: list[SpeakingAnswerInput] = []
        answer_by_id: dict[str, SpeakingAnswer] = {}

        # Preserve question order when building inputs
        order_lookup = {q.id: q.order_index for q in questions}
        sorted_answers = sorted(answers, key=lambda a: order_lookup.get(a.question_id, 999))

        for ans in sorted_answers:
            q = question_by_id.get(ans.question_id)
            audio_bytes = await storage.load(ans.audio_path)
            answer_by_id[ans.id] = ans
            answer_inputs.append(
                SpeakingAnswerInput(
                    answer_id=ans.id,
                    question_id=ans.question_id,
                    part=ans.part,  # type: ignore[arg-type]
                    prompt_text=q.prompt_text if q else "",
                    sample_answer=q.sample_answer if q else "",
                    audio_url=ans.audio_url,
                    audio_bytes=audio_bytes,
                    mime_type=ans.mime_type,
                )
            )

        pipeline = SpeakingScoringPipeline(
            llm_provider=_build_llm_provider(),
            stt_provider=_build_stt_provider(),
            pronunciation_provider=_build_pronunciation_provider(),
            audio_analyzer=AudioQualityAnalyzer(),
            asr_confidence_threshold=settings.asr_confidence_threshold,
            rubric_version=settings.speaking_rubric_version,
            prompt_version=settings.speaking_prompt_version,
            thinking_budget=settings.gemini_thinking_budget_rubric,
        )
        output = await pipeline.run(answer_inputs)
        elapsed_ms = output.processing_time_ms or int((time.perf_counter() - start_ts) * 1000)

        # Persist per-answer analysis artifacts back to SpeakingAnswer rows
        for qf in output.question_feedbacks:
            ans_row = answer_by_id.get(qf.answer_id)
            if ans_row is not None:
                ans_row.audio_quality_json = qf.audio_quality.model_dump()
                ans_row.transcript_json = {
                    "raw_transcript": qf.raw_transcript,
                    "punctuated_transcript": qf.punctuated_transcript,
                    "words": [w.model_dump() for w in qf.words],
                }
                ans_row.fluency_metrics_json = qf.fluency_metrics.model_dump()
                ans_row.pronunciation_json = {
                    "issues": [p.model_dump() for p in qf.pronunciation_issues]
                }

        clear_retry_metadata(session)
        transition_session(
            session,
            ExamState.QUALITY_CHECK,
            note=(
                f"Confidence={output.confidence:.2f}, "
                f"requires_human_review={output.requires_human_review}, "
                f"guardrails={output.guardrails_triggered}"
            ),
        )

        final_state = (
            ExamState.MANUAL_REVIEW if output.requires_human_review else ExamState.COMPLETED
        )
        transition_session(
            session,
            final_state,
            note=(
                "Flagged for manual review due to audio quality or confidence guardrails"
                if final_state == ExamState.MANUAL_REVIEW
                else "Speaking scoring completed"
            ),
        )

        result_payload = output.model_dump()
        result_payload["is_official"] = False
        result_payload["score_label"] = "AI Estimated Band Score"

        scoring_run = ScoringRun(
            session_id=session.id,
            test_version=test_version,
            rubric_version=output.rubric_version,
            model_version=output.model_version,
            prompt_version=output.prompt_version,
            processing_time_ms=elapsed_ms,
            confidence=output.confidence,
            evidence_json=dict(output.evidence or {}),
            raw_score=None,
            total_questions=len(questions),
            band_score=float(output.overall_band) if output.overall_band is not None else 0.0,
            is_official=False,
            score_label="AI Estimated Band Score",
            result_json=result_payload,
            status=final_state.value,
        )
        db.add(scoring_run)
        await db.commit()

    except (AllLLMProvidersUnavailableError, ProviderTransientError, LLMRetryExhaustedError) as exc:
        logger.warning("Speaking scoring hit LLM retry limit for session %s: %s", session_id, exc)
        final_state = handle_transient_scoring_failure(
            session,
            str(exc),
            retry_delay_seconds=settings.retry_delay_seconds,
            max_scoring_retries=settings.max_scoring_retries,
        )
        retry_run = ScoringRun(
            session_id=session.id,
            test_version=test_version,
            rubric_version=settings.speaking_rubric_version,
            model_version=(
                f"gemini:{settings.gemini_model}"
                if settings.llm_provider == "gemini"
                else settings.llm_provider
            ),
            prompt_version=settings.speaking_prompt_version,
            processing_time_ms=int((time.perf_counter() - start_ts) * 1000),
            confidence=0.0,
            evidence_json={
                "retryable_error": str(exc),
                "status_code": exc.status_code,
                "attempts": exc.attempts,
                "retry_count": session.retry_count,
                "next_retry_at": session.next_retry_at.isoformat() if session.next_retry_at else None,
            },
            band_score=0.0,
            is_official=False,
            score_label="AI Estimated Band Score",
            result_json={
                "error": str(exc),
                "status_code": exc.status_code,
                "attempts": exc.attempts,
                "retryable": final_state == ExamState.NEEDS_RETRY,
                "retry_count": session.retry_count,
                "next_retry_at": session.next_retry_at.isoformat() if session.next_retry_at else None,
                "is_official": False,
                "score_label": "AI Estimated Band Score",
            },
            status=final_state.value,
        )
        db.add(retry_run)
        await db.commit()

    except Exception as exc:
        logger.exception("Speaking scoring pipeline failed for session %s", session_id)
        try:
            transition_session(session, ExamState.FAILED, note=f"Speaking scoring error: {exc}")
        except ValueError:
            session.status = ExamState.FAILED.value
        failed_run = ScoringRun(
            session_id=session.id,
            test_version=test_version,
            rubric_version=settings.speaking_rubric_version,
            model_version="error",
            prompt_version=settings.speaking_prompt_version,
            processing_time_ms=int((time.perf_counter() - start_ts) * 1000),
            confidence=0.0,
            evidence_json={"error": str(exc)},
            band_score=0.0,
            is_official=False,
            score_label="AI Estimated Band Score",
            result_json={
                "error": str(exc),
                "is_official": False,
                "score_label": "AI Estimated Band Score",
            },
            status=ExamState.FAILED.value,
        )
        db.add(failed_run)
        await db.commit()


async def _background_speaking_worker(session_id: str) -> None:
    """BackgroundTasks entrypoint that opens its own AsyncSessionLocal."""
    async with AsyncSessionLocal() as db:
        await _execute_speaking_scoring(db, session_id)


@router.get("/sessions/{session_id}", response_model=SpeakingSessionDetailResponse)
async def get_speaking_session(
    session_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> SpeakingSessionDetailResponse:
    session = await db.get(ExamSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)
    return await _build_speaking_detail_response(db, session_id)


@router.post("/sessions/{session_id}/mic-check", response_model=AudioQualityMetrics)
async def mic_check(
    session_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> AudioQualityMetrics:
    session = await db.get(ExamSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)

    audio_bytes = await file.read()
    mime_type = file.content_type or mime_for_filename(file.filename or "mic_check.wav")
    analyzer = AudioQualityAnalyzer()
    return analyzer.analyze(audio_bytes, mime_type=mime_type)


@router.post("/sessions/{session_id}/answers", response_model=SpeakingAnswerResponse)
async def upload_speaking_answer(
    session_id: str,
    file: UploadFile = File(...),
    question_id: str = Form(...),
    part: int = Form(...),
    started_at: str | None = Form(default=None),
    ended_at: str | None = Form(default=None),
    prep_duration_sec: float = Form(default=0.0),
    speaking_duration_sec: float = Form(default=0.0),
    replay_count: int = Form(default=0),
    disconnect_events: str = Form(default="[]"),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> SpeakingAnswerResponse:
    session = await db.get(ExamSession, session_id, with_for_update=True)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)
    if session.skill != "speaking":
        raise HTTPException(status_code=400, detail="Session is not a speaking session")
    if session.is_locked:
        raise HTTPException(
            status_code=409,
            detail="Session is locked after submission and can no longer accept recordings.",
        )

    editable(session)
    question = await db.get(SpeakingQuestion, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Speaking question not found")

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty")

    mime_type = file.content_type or mime_for_filename(file.filename or "answer.webm")
    ext = extension_for_mime(mime_type)
    filename = f"part{part}_{question_id}{ext}"

    storage = get_audio_storage()
    stored = await storage.save(
        session_id=session.id,
        filename=filename,
        data=audio_bytes,
        mime_type=mime_type,
    )

    try:
        parsed_disconnects = json.loads(disconnect_events) if disconnect_events else []
        if not isinstance(parsed_disconnects, list):
            parsed_disconnects = []
    except json.JSONDecodeError:
        parsed_disconnects = []

    existing = (
        await db.execute(
            select(SpeakingAnswer).where(
                SpeakingAnswer.session_id == session.id,
                SpeakingAnswer.question_id == question_id,
            )
        )
    ).scalar_one_or_none()

    parsed_started = _parse_iso_datetime(started_at)
    parsed_ended = _parse_iso_datetime(ended_at)

    if existing is None:
        ans = SpeakingAnswer(
            session_id=session.id,
            question_id=question_id,
            part=part,
            audio_path=stored.storage_path,
            audio_url=stored.audio_url,
            mime_type=stored.mime_type,
            started_at=parsed_started,
            ended_at=parsed_ended,
            prep_duration_sec=prep_duration_sec,
            speaking_duration_sec=speaking_duration_sec,
            replay_count=replay_count,
            disconnect_events_json=parsed_disconnects,
        )
        db.add(ans)
    else:
        ans = existing
        ans.part = part
        ans.audio_path = stored.storage_path
        ans.audio_url = stored.audio_url
        ans.mime_type = stored.mime_type
        ans.started_at = parsed_started
        ans.ended_at = parsed_ended
        ans.prep_duration_sec = prep_duration_sec
        ans.speaking_duration_sec = speaking_duration_sec
        ans.replay_count = replay_count
        ans.disconnect_events_json = parsed_disconnects

    await db.commit()
    await db.refresh(ans)
    return _serialize_speaking_answer(ans)


@router.get("/audio/{session_id}/{filename}")
async def stream_speaking_audio(
    session_id: str,
    filename: str,
    range_header: str | None = Header(default=None, alias="Range"),
) -> Response:
    storage = get_audio_storage()
    try:
        data = await storage.load_by_session_filename(session_id, filename)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail="Audio recording not found") from exc

    media_type = mime_for_filename(filename)
    total_size = len(data)

    if range_header and range_header.startswith("bytes="):
        try:
            range_spec = range_header.replace("bytes=", "").split(",")[0].strip()
            start_str, end_str = range_spec.split("-")
            start = int(start_str) if start_str else 0
            end = int(end_str) if end_str else total_size - 1
            start = max(0, min(start, total_size - 1))
            end = max(start, min(end, total_size - 1))
            chunk = data[start : end + 1]
            return Response(
                content=chunk,
                status_code=206,
                media_type=media_type,
                headers={
                    "Accept-Ranges": "bytes",
                    "Content-Range": f"bytes {start}-{end}/{total_size}",
                    "Content-Length": str(len(chunk)),
                },
            )
        except ValueError:
            pass

    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Accept-Ranges": "bytes",
            "Content-Length": str(total_size),
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.post("/sessions/{session_id}/submit", response_model=SpeakingSessionDetailResponse)
async def submit_speaking_session(
    session_id: str,
    background_tasks: BackgroundTasks,
    sync: bool = Query(default=False),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> SpeakingSessionDetailResponse:
    session = await db.get(ExamSession, session_id, with_for_update=True)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)
    if session.skill != "speaking":
        raise HTTPException(status_code=400, detail="Session is not a speaking session")
    if session.is_locked:
        raise HTTPException(
            status_code=409,
            detail="Session has already been submitted and locked.",
        )
    if session.status != ExamState.IN_PROGRESS.value:
        raise HTTPException(
            status_code=409,
            detail=f"Session must be IN_PROGRESS before submission (current: {session.status}).",
        )

    transition_session(session, ExamState.SUBMITTED, note="User submitted speaking exam")
    transition_session(
        session, ExamState.PREPROCESSING, note="Queued speaking recordings for analysis"
    )
    await db.commit()

    if sync:
        await _execute_speaking_scoring(db, session.id)
    else:
        background_tasks.add_task(_background_speaking_worker, session.id)

    return await _build_speaking_detail_response(db, session.id)
