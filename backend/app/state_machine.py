from __future__ import annotations

from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.models.entities import ExamSession


class ExamState(str, Enum):
    CREATED = "CREATED"
    IN_PROGRESS = "IN_PROGRESS"
    SUBMITTED = "SUBMITTED"
    PREPROCESSING = "PREPROCESSING"
    SCORING = "SCORING"
    QUALITY_CHECK = "QUALITY_CHECK"
    COMPLETED = "COMPLETED"
    NEEDS_RETRY = "NEEDS_RETRY"
    MANUAL_REVIEW = "MANUAL_REVIEW"
    FAILED = "FAILED"


ALLOWED_TRANSITIONS: dict[ExamState, set[ExamState]] = {
    ExamState.CREATED: {ExamState.IN_PROGRESS, ExamState.FAILED},
    ExamState.IN_PROGRESS: {ExamState.SUBMITTED, ExamState.FAILED},
    ExamState.SUBMITTED: {ExamState.PREPROCESSING, ExamState.FAILED},
    ExamState.PREPROCESSING: {ExamState.SCORING, ExamState.NEEDS_RETRY, ExamState.FAILED},
    ExamState.SCORING: {ExamState.QUALITY_CHECK, ExamState.NEEDS_RETRY, ExamState.FAILED},
    ExamState.QUALITY_CHECK: {
        ExamState.COMPLETED,
        ExamState.MANUAL_REVIEW,
        ExamState.NEEDS_RETRY,
        ExamState.FAILED,
    },
    ExamState.NEEDS_RETRY: {
        ExamState.PREPROCESSING,
        ExamState.SCORING,
        ExamState.MANUAL_REVIEW,
        ExamState.FAILED,
    },
    ExamState.MANUAL_REVIEW: {ExamState.COMPLETED, ExamState.FAILED},
    ExamState.COMPLETED: set(),
    ExamState.FAILED: {ExamState.NEEDS_RETRY},
}


def can_transition(current: ExamState | str, target: ExamState | str) -> bool:
    current_state = ExamState(current)
    target_state = ExamState(target)
    return target_state in ALLOWED_TRANSITIONS[current_state]


def transition_session(
    session: ExamSession,
    target_state: ExamState | str,
    note: str | None = None,
) -> ExamSession:
    """Validate and apply a state transition on an ExamSession.

    Appends a timestamped audit entry to `session.state_history_json` and raises
    `ValueError` if the transition is not permitted.
    """
    current_state = ExamState(session.status)
    next_state = ExamState(target_state)

    if next_state not in ALLOWED_TRANSITIONS[current_state]:
        raise ValueError(
            f"Invalid exam session transition: {current_state.value} -> {next_state.value}"
        )

    now = datetime.now(timezone.utc)
    history = list(session.state_history_json or [])
    history.append(
        {
            "state": next_state.value,
            "from_state": current_state.value,
            "to_state": next_state.value,
            "timestamp": now.isoformat(),
            "note": note,
        }
    )

    session.status = next_state.value
    session.state_history_json = history
    session.updated_at = now

    if next_state == ExamState.IN_PROGRESS and session.started_at is None:
        session.started_at = now
    elif next_state == ExamState.SUBMITTED:
        session.is_locked = True
        if session.submitted_at is None:
            session.submitted_at = now

    return session


def handle_transient_scoring_failure(
    session: ExamSession,
    error_message: str,
    *,
    retry_delay_seconds: int = 120,
    max_scoring_retries: int = 3,
    now: datetime | None = None,
) -> ExamState:
    """Apply retry policy when LLM scoring fails due to transient errors (429/503/timeout).

    - Increments `retry_count` and stores `last_error`.
    - If `retry_count <= max_scoring_retries`: schedules `next_retry_at = now + retry_delay_seconds`
      and transitions to `NEEDS_RETRY`.
    - If `retry_count > max_scoring_retries`: clears `next_retry_at` and transitions to `FAILED`.
    """
    current_time = now or datetime.now(timezone.utc)
    session.retry_count = (session.retry_count or 0) + 1
    session.last_error = str(error_message)[:2000]

    if session.retry_count <= max_scoring_retries:
        session.next_retry_at = current_time + timedelta(seconds=retry_delay_seconds)
        target = ExamState.NEEDS_RETRY
        note = (
            f"Transient LLM failure (attempt {session.retry_count}/{max_scoring_retries}); "
            f"scheduled retry at {session.next_retry_at.isoformat()}: {session.last_error}"
        )
    else:
        session.next_retry_at = None
        target = ExamState.FAILED
        note = (
            f"Exceeded max scoring retries ({max_scoring_retries}); marking FAILED: "
            f"{session.last_error}"
        )

    try:
        transition_session(session, target, note=note)
    except ValueError:
        session.status = target.value
    return target


def clear_retry_metadata(session: ExamSession) -> None:
    """Clear retry scheduling fields after a successful scoring run."""
    session.next_retry_at = None
    session.last_error = None
