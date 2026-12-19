from __future__ import annotations

import time
from datetime import timedelta
from app.models.entities import utc_now
from app.workers.deadlines import editable, utc
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_active_user
from app.config import settings
from app.database import get_db
from app.visuals import snapshot, visual_fields, attachments
from app.engines.skills import active_prompts
from app.engines.answer_engine import QuestionRule, grade_objective_section
from app.engines.llm_base import (
    AllLLMProvidersUnavailableError,
    LLMProvider,
    LLMRetryExhaustedError,
    ProviderTransientError,
)
from app.engines.objective_explainer import ObjectiveExplanationEngine, WrongAnswerInput
from app.engines.provider_factory import build_llm_provider, build_vision_provider
from app.engines.writing_pipeline import (
    MockLLMProvider,
    WritingScoringPipeline,
    count_words,
)
from app.models.entities import ExamSession, ExamTest, ScoringRun, User
from app.redis_client import redis_client
from app.routers.tests import serialize_test_detail
from app.schemas.sessions import (
    CreateSessionRequest,
    ExamSessionResponse,
    SaveAnswersRequest,
    ScoringRunResponse,
    SessionDetailResponse,
    SessionResultResponse,
    StateHistoryEntry,
)
from app.state_machine import (
    ExamState,
    clear_retry_metadata,
    handle_transient_scoring_failure,
    transition_session,
)

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _build_llm_provider() -> LLMProvider:
    return build_llm_provider(settings)


def serialize_session(session: ExamSession) -> ExamSessionResponse:
    history = [
        StateHistoryEntry(**entry) for entry in (session.state_history_json or [])
    ]
    return ExamSessionResponse(
        server_now=utc_now(), deadline=utc(session.deadline), mode=session.exam_mode or "practice",
        id=session.id,
        test_id=session.test_id,
        user_id=session.user_id,
        skill=session.skill,  # type: ignore[arg-type]
        test_format=session.test_format,  # type: ignore[arg-type]
        status=session.status,
        is_locked=session.is_locked,
        started_at=session.started_at,
        submitted_at=session.submitted_at,
        answers=dict(session.answers_json or {}),
        writing_task1_text=session.writing_task1_text,
        writing_task2_text=session.writing_task2_text,
        writing_task1_word_count=session.writing_task1_word_count,
        writing_task2_word_count=session.writing_task2_word_count,
        state_history=history,
        retry_count=session.retry_count or 0,
        next_retry_at=session.next_retry_at,
        last_error=session.last_error,
        created_at=session.created_at,
        updated_at=session.updated_at,
    )


def serialize_scoring_run(run: ScoringRun) -> ScoringRunResponse:
    return ScoringRunResponse(
        simulation=bool((run.evidence_json or {}).get("simulation")),
        id=run.id,
        session_id=run.session_id,
        test_version=run.test_version,
        rubric_version=run.rubric_version,
        model_version=run.model_version,
        prompt_version=run.prompt_version,
        processing_time_ms=run.processing_time_ms,
        confidence=run.confidence,
        evidence=dict(run.evidence_json or {}),
        raw_score=run.raw_score,
        total_questions=run.total_questions,
        band_score=run.band_score,
        is_official=False,
        score_label="AI Estimated Band Score",
        status=run.status,
        created_at=run.created_at,
    )


def _assert_session_access(session: ExamSession, current_user: User) -> None:
    if session.user_id != current_user.id and not (
        current_user.is_staff or current_user.is_superuser
    ):
        raise HTTPException(
            status_code=403,
            detail="You do not have permission to access this exam session.",
        )


@router.post("", response_model=ExamSessionResponse, status_code=201)
async def create_session(
    payload: CreateSessionRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> ExamSessionResponse:
    test_stmt = select(ExamTest).where(
        or_(ExamTest.id == payload.test_id, ExamTest.slug == payload.test_id)
    )
    test = (await db.execute(test_stmt)).scalar_one_or_none()
    if test is None:
        raise HTTPException(status_code=404, detail="Test not found")

    if test.visibility == "private":
        if not (
            test.owner_id == current_user.id
            or current_user.is_staff
            or current_user.is_superuser
        ):
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to start a session for this private material",
            )

    session=new_exam(db,test,current_user,payload)
    await db.commit()
    await db.refresh(session)
    return serialize_session(session)


def new_exam(db,test,current_user,payload):
    session = ExamSession(
        exam_mode=payload.mode,
        writing_snapshot=snapshot(test) if test.skill == "writing" else None,
        test_id=test.id,
        user_id=current_user.id,
        skill=test.skill,
        test_format=test.test_format,
        status=ExamState.CREATED.value,
        is_locked=False,
        answers_json={},
        state_history_json=[],
    )

    if payload.auto_start:
        transition_session(session, ExamState.IN_PROGRESS, note="Auto-started on creation")

    if session.started_at and payload.mode=="exam":
        session.deadline=session.started_at+timedelta(minutes=max(1,test.duration_minutes))

    test.popularity_count = (test.popularity_count or 0) + 1
    db.add(session)
    return session


@router.post("/{session_id}/start", response_model=ExamSessionResponse)
async def start_session(
    session_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> ExamSessionResponse:
    session = await db.get(ExamSession, session_id, with_for_update=True)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)

    try:
        transition_session(session, ExamState.IN_PROGRESS, note="Session started by user")
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc

    if session.exam_mode=="exam" and session.started_at and not session.deadline:
        test=await db.get(ExamTest,session.test_id)
        session.deadline=session.started_at+timedelta(minutes=max(1,test.duration_minutes))
    await db.commit()
    await db.refresh(session)
    return serialize_session(session)


@router.get("", response_model=list[ExamSessionResponse])
async def list_sessions(
    user_id: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[ExamSessionResponse]:
    stmt = select(ExamSession).order_by(desc(ExamSession.created_at)).limit(limit)
    if user_id and (current_user.is_staff or current_user.is_superuser):
        stmt = stmt.where(ExamSession.user_id == user_id)
    else:
        stmt = stmt.where(ExamSession.user_id == current_user.id)
    sessions = (await db.execute(stmt)).scalars().all()
    return [serialize_session(s) for s in sessions]


@router.get("/{session_id}", response_model=SessionDetailResponse)
async def get_session(
    session_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> SessionDetailResponse:
    session = await db.get(ExamSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)

    test = await db.get(ExamTest, session.test_id)
    if test is None:
        raise HTTPException(status_code=404, detail="Associated test not found")

    run_stmt = (
        select(ScoringRun)
        .where(ScoringRun.session_id == session.id)
        .order_by(desc(ScoringRun.created_at))
        .limit(1)
    )
    latest_run = (await db.execute(run_stmt)).scalar_one_or_none()

    include_key = session.exam_mode=="learn" or session.is_locked or session.status in {
        ExamState.COMPLETED.value,
        ExamState.MANUAL_REVIEW.value,
    }

    return SessionDetailResponse(
        session=serialize_session(session),
        test=serialize_test_detail(test, include_key=include_key).model_copy(update=await visual_fields(db, test, session)),
        scoring_run=serialize_scoring_run(latest_run) if latest_run else None,
        result=dict(latest_run.result_json) if latest_run else None,
    )


@router.patch("/{session_id}/answers", response_model=ExamSessionResponse)
async def save_answers(
    session_id: str,
    payload: SaveAnswersRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> ExamSessionResponse:
    session = await db.get(ExamSession, session_id, with_for_update=True)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)
    if session.is_locked:
        raise HTTPException(
            status_code=409,
            detail="Session is locked after submission and can no longer be edited.",
        )

    editable(session)
    if session.status!=ExamState.IN_PROGRESS.value:
        raise HTTPException(409,"Hãy bắt đầu phần thi trước khi lưu.")
    if payload.answers is not None:
        merged = dict(session.answers_json or {})
        merged.update(payload.answers)
        session.answers_json = merged

    if payload.writing_task1_text is not None:
        session.writing_task1_text = payload.writing_task1_text
        session.writing_task1_word_count = count_words(payload.writing_task1_text)

    if payload.writing_task2_text is not None:
        session.writing_task2_text = payload.writing_task2_text
        session.writing_task2_word_count = count_words(payload.writing_task2_text)

    await db.commit()
    await db.refresh(session)

    await redis_client.set_json(
        f"session:{session.id}:autosave",
        {
            "answers": session.answers_json,
            "writing_task1_word_count": session.writing_task1_word_count,
            "writing_task2_word_count": session.writing_task2_word_count,
        },
        ttl_seconds=3600,
    )

    return serialize_session(session)


async def execute_writing_scoring(
    db: AsyncSession,
    session: ExamSession,
    test: ExamTest,
    *,
    start_ts: float | None = None,
) -> tuple[ScoringRun, dict[str, Any]]:
    """Run Writing scoring for a session already in `SCORING` state (used by submit & retry worker)."""
    t0 = start_ts if start_ts is not None else time.perf_counter()
    try:
        provider = _build_llm_provider()
        if isinstance(provider, MockLLMProvider) and settings.llm_provider != "mock":
            raise ProviderTransientError("Chưa cấu hình nhà cung cấp AI.", status_code=503)
        fields = await visual_fields(db, test, session)
        figures = attachments(fields) if session.writing_task1_text else []
        pipeline = WritingScoringPipeline(
            figures=figures, chart_type=fields["task1_chart_type"],
            external_chart=bool(fields["task1_chart_url"]),
            vision=build_vision_provider(settings) if figures else None,
            lazy=True,
            prompts=await active_prompts(db),
            provider=provider,
            rubric_version=settings.rubric_version,
            prompt_version=settings.prompt_version,
            thinking_budget=settings.gemini_thinking_budget_rubric,
        )
        try:
            writing_output = await pipeline.score_submission(
                task1_prompt=fields["task1_prompt"],
                task1_essay=session.writing_task1_text,
                task2_prompt=fields["task2_prompt"],
                task2_essay=session.writing_task2_text,
            )
        except LLMRetryExhaustedError:
            raise
        except Exception as exc:
            raise ProviderTransientError("Không thể xác thực kết quả chấm Writing.", status_code=502) from exc
        if isinstance(provider, MockLLMProvider):
            writing_output.score_label = "Mô phỏng • Không phải điểm AI"
        elapsed_ms = writing_output.processing_time_ms or int((time.perf_counter() - t0) * 1000)

        clear_retry_metadata(session)
        transition_session(
            session,
            ExamState.QUALITY_CHECK,
            note=f"Confidence={writing_output.confidence:.2f}, manual_review={writing_output.needs_manual_review}",
        )

        final_state = (
            ExamState.MANUAL_REVIEW
            if writing_output.needs_manual_review
            else ExamState.COMPLETED
        )
        transition_session(
            session,
            final_state,
            note=(
                "Flagged for manual review due to low confidence or consistency warnings"
                if final_state == ExamState.MANUAL_REVIEW
                else "Writing scoring completed"
            ),
        )

        result_payload = writing_output.model_dump()
        result_payload["is_official"] = False
        result_payload["score_label"] = writing_output.score_label

        scoring_run = ScoringRun(
            session_id=session.id,
            test_version=test.test_version,
            rubric_version=writing_output.rubric_version,
            model_version=writing_output.model_version,
            prompt_version=writing_output.prompt_version,
            processing_time_ms=elapsed_ms,
            confidence=writing_output.confidence,
            evidence_json=dict(writing_output.evidence or {}),
            raw_score=None,
            total_questions=None,
            band_score=writing_output.overall_band,
            is_official=False,
            score_label=writing_output.score_label,
            result_json=result_payload,
            status=final_state.value,
        )
        db.add(scoring_run)
        await db.commit()
        await db.refresh(session)
        await db.refresh(scoring_run)
        return scoring_run, result_payload

    except (AllLLMProvidersUnavailableError, ProviderTransientError, LLMRetryExhaustedError) as exc:
        final_state = handle_transient_scoring_failure(
            session,
            str(exc),
            retry_delay_seconds=settings.retry_delay_seconds,
            max_scoring_retries=settings.max_scoring_retries,
        )
        retry_payload: dict[str, Any] = {
            "error": str(exc),
            "status_code": exc.status_code,
            "attempts": exc.attempts,
            "retryable": final_state == ExamState.NEEDS_RETRY,
            "retry_count": session.retry_count,
            "next_retry_at": session.next_retry_at.isoformat() if session.next_retry_at else None,
            "is_official": False,
            "score_label": "AI Estimated Band Score",
        }
        retry_run = ScoringRun(
            session_id=session.id,
            test_version=test.test_version,
            rubric_version=settings.rubric_version,
            model_version=(
                f"gemini:{settings.gemini_model}"
                if settings.llm_provider == "gemini"
                else settings.llm_provider
            ),
            prompt_version=settings.prompt_version,
            processing_time_ms=int((time.perf_counter() - t0) * 1000),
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
            result_json=retry_payload,
            status=final_state.value,
        )
        db.add(retry_run)
        await db.commit()
        await db.refresh(session)
        await db.refresh(retry_run)
        return retry_run, retry_payload


@router.post("/{session_id}/submit", response_model=SessionResultResponse)
async def submit_session(
    session_id: str,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> SessionResultResponse:
    session = await db.get(ExamSession, session_id, with_for_update=True)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    _assert_session_access(session, current_user)

    if session.is_locked:
        raise HTTPException(status_code=409, detail="Session has already been submitted and locked.")

    if session.status != ExamState.IN_PROGRESS.value:
        raise HTTPException(
            status_code=409,
            detail=f"Session must be IN_PROGRESS before submission (current: {session.status}).",
        )

    test = await db.get(ExamTest, session.test_id)
    if test is None:
        raise HTTPException(status_code=404, detail="Associated test not found")

    start_ts = time.perf_counter()

    if session.skill=="speaking":
        raise HTTPException(409,"Dùng luồng nộp Speaking.")
    timed_out=bool(session.deadline and utc(session.deadline)<=utc_now())
    # Step 1: Lock and transition IN_PROGRESS -> SUBMITTED -> PREPROCESSING -> SCORING
    transition_session(session, ExamState.SUBMITTED, note="Time expired" if timed_out else "User submitted exam")
    transition_session(session, ExamState.PREPROCESSING, note="Validating submission payload")
    transition_session(session, ExamState.SCORING, note=f"Running {session.skill} scoring engine")

    try:
        if timed_out and session.skill=="writing" and not any((x or "").strip() for x in (session.writing_task1_text,session.writing_task2_text)):
            transition_session(session, ExamState.FAILED,note="Hết giờ, chưa có bài viết.")
            await db.commit()
            raise HTTPException(409,"Hết giờ, chưa có bài viết.")
        if session.skill in ("reading", "listening"):
            raw_questions: list[dict[str, Any]] = list(test.questions_json or [])
            rules = [
                QuestionRule(
                    question_id=q["question_id"],
                    question_number=q["question_number"],
                    question_type=q["question_type"],
                    accepted_answers=q["accepted_answers"],
                    case_sensitive=q.get("case_sensitive", False),
                    allow_plural=q.get("allow_plural", False),
                    allow_uk_us_spelling=q.get("allow_uk_us_spelling", True),
                    allow_number_word_equiv=q.get("allow_number_word_equiv", True),
                    max_words=q.get("max_words"),
                    max_numbers=q.get("max_numbers"),
                )
                for q in raw_questions
            ]

            grade_result = grade_objective_section(
                answers=dict(session.answers_json or {}),
                rules=rules,
                skill=session.skill,  # type: ignore[arg-type]
                test_format=session.test_format,  # type: ignore[arg-type]
            )
            elapsed_ms = int((time.perf_counter() - start_ts) * 1000)

            question_meta = {q["question_id"]: q for q in raw_questions}
            enriched_details: list[dict[str, Any]] = []
            wrong_inputs: list[WrongAnswerInput] = []
            for item in grade_result.details:
                meta = question_meta.get(item.question_id, {})
                detail_dict = item.model_dump()
                detail_dict.update(
                    {
                        "prompt": meta.get("prompt", ""),
                        "question_type": meta.get("question_type", ""),
                        "accepted_answers": meta.get("accepted_answers", []),
                        "explanation_en": meta.get("explanation_en", ""),
                        "explanation_vi": meta.get("explanation_vi", ""),
                    }
                )
                quote=meta.get("evidence","")
                if isinstance(quote,str) and quote and quote in ((test.passage_content if session.skill=="reading" else test.transcript) or ""):
                    detail_dict["source_quote"]=quote
                enriched_details.append(detail_dict)
                if not item.is_correct:
                    wrong_inputs.append(
                        WrongAnswerInput(
                            question_id=item.question_id,
                            question_number=item.question_number,
                            question_type=meta.get("question_type", ""),
                            prompt=meta.get("prompt", ""),
                            user_answer=item.user_answer,
                            accepted_answers=meta.get("accepted_answers", []),
                            failure_reason=item.failure_reason,
                        )
                    )

            explainer_evidence: dict[str, Any] = {}
            provider = _build_llm_provider()
            source_text = (
                (test.passage_content or "")
                if session.skill == "reading"
                else (test.transcript or "")
            )
            if wrong_inputs and source_text and not isinstance(provider, MockLLMProvider):
                explainer = ObjectiveExplanationEngine(
                    provider=provider,
                    thinking_budget=settings.gemini_thinking_budget_explanation,
                )
                exp_res = await explainer.explain_wrong_answers(
                    skill=session.skill,  # type: ignore[arg-type]
                    source_text=source_text,
                    wrong_items=wrong_inputs,
                )
                for d in enriched_details:
                    ai_exp = exp_res.explanations_by_qid.get(d["question_id"])
                    if ai_exp is not None:
                        d["ai_error_category"] = ai_exp.error_category
                        d["ai_passage_quote"] = ai_exp.passage_quote
                        d["ai_explanation_vi"] = ai_exp.explanation_vi
                        if not d.get("explanation_vi"):
                            d["explanation_vi"] = ai_exp.explanation_vi
                explainer_evidence = {
                    "explanation_model_version": exp_res.model_version,
                    "dropped_hallucinated_quotes": exp_res.dropped_hallucinated_quotes,
                    "token_usage": exp_res.token_usage.model_dump(),
                }
                elapsed_ms = int((time.perf_counter() - start_ts) * 1000)

            result_payload: dict[str, Any] = {
                "skill": grade_result.skill,
                "test_format": grade_result.test_format,
                "raw_score": grade_result.raw_score,
                "total_questions": grade_result.total_questions,
                "scaled_raw_40": grade_result.scaled_raw_40,
                "band_score": grade_result.band_score,
                "is_official": False,
                "score_label": "AI Estimated Band Score",
                "details": enriched_details,
            }
            if explainer_evidence.get("token_usage"):
                result_payload["token_usage"] = explainer_evidence["token_usage"]
            if session.skill == "listening":
                result_payload["transcript"] = test.transcript

            transition_session(session, ExamState.QUALITY_CHECK, note="Deterministic check passed")
            transition_session(session, ExamState.COMPLETED, note="Objective scoring completed")

            scoring_run = ScoringRun(
                session_id=session.id,
                test_version=test.test_version,
                rubric_version=f"ielts-{session.skill}-{session.test_format}-v1",
                model_version="deterministic-answer-engine-v1",
                prompt_version="n/a",
                processing_time_ms=elapsed_ms,
                confidence=1.0,
                evidence_json={
                    "scaled_raw_40": grade_result.scaled_raw_40,
                    "raw_score": grade_result.raw_score,
                    "total_questions": grade_result.total_questions,
                    **explainer_evidence,
                },
                raw_score=grade_result.raw_score,
                total_questions=grade_result.total_questions,
                band_score=grade_result.band_score,
                is_official=False,
                score_label="AI Estimated Band Score",
                result_json=result_payload,
                status=ExamState.COMPLETED.value,
            )

        elif session.skill == "writing":
            scoring_run, result_payload = await execute_writing_scoring(
                db, session, test, start_ts=start_ts
            )
            await redis_client.delete(f"session:{session.id}:autosave")
            return SessionResultResponse(
                session=serialize_session(session),
                scoring_run=serialize_scoring_run(scoring_run),
                result=result_payload,
            )
        else:
            raise ValueError(f"Unsupported skill: {session.skill}")

    except HTTPException:
        raise
    except (AllLLMProvidersUnavailableError, ProviderTransientError, LLMRetryExhaustedError) as exc:
        final_state = handle_transient_scoring_failure(
            session,
            str(exc),
            retry_delay_seconds=settings.retry_delay_seconds,
            max_scoring_retries=settings.max_scoring_retries,
        )
        retry_payload: dict[str, Any] = {
            "error": str(exc),
            "status_code": exc.status_code,
            "attempts": exc.attempts,
            "retryable": final_state == ExamState.NEEDS_RETRY,
            "retry_count": session.retry_count,
            "next_retry_at": session.next_retry_at.isoformat() if session.next_retry_at else None,
            "is_official": False,
            "score_label": "AI Estimated Band Score",
        }
        retry_run = ScoringRun(
            session_id=session.id,
            test_version=test.test_version,
            rubric_version=settings.rubric_version,
            model_version=(
                f"gemini:{settings.gemini_model}"
                if settings.llm_provider == "gemini"
                else settings.llm_provider
            ),
            prompt_version=settings.prompt_version,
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
            result_json=retry_payload,
            status=final_state.value,
        )
        db.add(retry_run)
        await db.commit()
        await db.refresh(session)
        await db.refresh(retry_run)
        return SessionResultResponse(
            session=serialize_session(session),
            scoring_run=serialize_scoring_run(retry_run),
            result=retry_payload,
        )

    except Exception as exc:
        transition_session(session, ExamState.FAILED, note=f"Scoring error: {exc}")
        failed_run = ScoringRun(
            session_id=session.id,
            test_version=test.test_version,
            rubric_version=settings.rubric_version,
            model_version="error",
            prompt_version=settings.prompt_version,
            processing_time_ms=int((time.perf_counter() - start_ts) * 1000),
            confidence=0.0,
            evidence_json={"error": str(exc)},
            band_score=0.0,
            is_official=False,
            score_label="AI Estimated Band Score",
            result_json={"error": str(exc), "is_official": False, "score_label": "AI Estimated Band Score"},
            status=ExamState.FAILED.value,
        )
        db.add(failed_run)
        await db.commit()
        raise HTTPException(status_code=500, detail=f"Scoring pipeline failed: {exc}") from exc

    db.add(scoring_run)
    await db.commit()
    await db.refresh(session)
    await db.refresh(scoring_run)

    await redis_client.delete(f"session:{session.id}:autosave")

    return SessionResultResponse(
        session=serialize_session(session),
        scoring_run=serialize_scoring_run(scoring_run),
        result=result_payload,
    )
