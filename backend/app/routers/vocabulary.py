from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_active_user, get_optional_user
from app.database import get_db
from app.engines.sm2_engine import SM2Rating, review_card
from app.models.entities import User, UserFlashcardProgress, VocabularyWord
from app.schemas.vocabulary import (
    FlashcardReviewRequest,
    FlashcardStatsResponse,
    FlashcardTopicStats,
    ReviewWordRequest,
    ReviewWordResponse,
    VocabProgressSchema,
    VocabTopicSummary,
    VocabularyWordResponse,
)

router = APIRouter(prefix="/vocabulary", tags=["vocabulary"])
flashcards_router = APIRouter(
    prefix="/flashcards",
    tags=["flashcards"],
    dependencies=[Depends(get_current_active_user)],
)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _is_due(progress: UserFlashcardProgress | None, now: datetime) -> bool:
    if progress is None:
        return True
    return _to_utc(progress.next_review_at) <= now


def _is_mastered(progress: UserFlashcardProgress | None) -> bool:
    return (
        progress is not None
        and progress.repetitions >= 2
        and progress.interval_days >= 6
    )


def _build_word_response(
    word: VocabularyWord,
    prog: UserFlashcardProgress | None,
    now: datetime,
) -> VocabularyWordResponse:
    due = _is_due(prog, now)
    if prog is None:
        prog_schema = VocabProgressSchema(
            repetitions=0,
            ease_factor=2.5,
            interval_days=0,
            next_review_at=now,
            last_reviewed_at=None,
            last_rating=None,
        )
    else:
        prog_schema = VocabProgressSchema(
            repetitions=prog.repetitions,
            ease_factor=prog.ease_factor,
            interval_days=prog.interval_days,
            next_review_at=_to_utc(prog.next_review_at),
            last_reviewed_at=_to_utc(prog.last_reviewed_at) if prog.last_reviewed_at else None,
            last_rating=prog.last_rating,
        )

    return VocabularyWordResponse(
        id=word.id,
        word=word.word,
        ipa=word.ipa,
        part_of_speech=word.part_of_speech,
        meaning_vi=word.meaning_vi,
        collocations=list(word.collocations_json or []),
        example_sentence=word.example_sentence,
        topic=word.topic,
        target_band=word.target_band,
        is_due=due,
        progress=prog_schema,
    )


async def _load_user_progress_map(
    db: AsyncSession, user_id: str | None
) -> dict[str, UserFlashcardProgress]:
    if not user_id:
        return {}
    rows = (
        await db.execute(
            select(UserFlashcardProgress).where(UserFlashcardProgress.user_id == user_id)
        )
    ).scalars().all()
    return {p.vocab_id: p for p in rows}


async def _apply_sm2_review(
    db: AsyncSession,
    user_id: str,
    vocab_id: str,
    rating: str,
) -> ReviewWordResponse:
    word = await db.get(VocabularyWord, vocab_id)
    if word is None:
        raise HTTPException(status_code=404, detail="Vocabulary word not found")

    stmt = select(UserFlashcardProgress).where(
        UserFlashcardProgress.user_id == user_id,
        UserFlashcardProgress.vocab_id == vocab_id,
    )
    progress = (await db.execute(stmt)).scalar_one_or_none()

    now = datetime.now(timezone.utc)
    sm2_result = review_card(
        rating=SM2Rating(rating),
        repetitions=progress.repetitions if progress else 0,
        ease_factor=progress.ease_factor if progress else 2.5,
        interval_days=progress.interval_days if progress else 0,
        now=now,
    )

    if progress is None:
        progress = UserFlashcardProgress(
            user_id=user_id,
            vocab_id=vocab_id,
            repetitions=sm2_result.repetitions,
            ease_factor=sm2_result.ease_factor,
            interval_days=sm2_result.interval_days,
            next_review_at=sm2_result.next_review_at,
            last_reviewed_at=now,
            last_rating=rating,
        )
        db.add(progress)
    else:
        progress.repetitions = sm2_result.repetitions
        progress.ease_factor = sm2_result.ease_factor
        progress.interval_days = sm2_result.interval_days
        progress.next_review_at = sm2_result.next_review_at
        progress.last_reviewed_at = now
        progress.last_rating = rating

    await db.commit()

    return ReviewWordResponse(
        word_id=vocab_id,
        repetitions=sm2_result.repetitions,
        ease_factor=sm2_result.ease_factor,
        interval_days=sm2_result.interval_days,
        next_review_at=sm2_result.next_review_at,
        quality=sm2_result.quality,
        last_rating=rating,
    )


# ---------------------------------------------------------------------------
# Public Vocabulary Browsing + Legacy Review Endpoint (/api/v1/vocabulary)
# ---------------------------------------------------------------------------


@router.get("/topics", response_model=list[VocabTopicSummary])
async def list_vocabulary_topics(
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[VocabTopicSummary]:
    words = (await db.execute(select(VocabularyWord))).scalars().all()
    progress_by_word = await _load_user_progress_map(
        db, current_user.id if current_user is not None else None
    )

    now = datetime.now(timezone.utc)
    topic_counts: dict[str, dict[str, int]] = {}
    for w in words:
        bucket = topic_counts.setdefault(w.topic, {"total": 0, "due": 0})
        bucket["total"] += 1
        if _is_due(progress_by_word.get(w.id), now):
            bucket["due"] += 1

    return [
        VocabTopicSummary(topic=topic, total_words=counts["total"], due_count=counts["due"])
        for topic, counts in sorted(topic_counts.items())
    ]


@router.get("/words", response_model=list[VocabularyWordResponse])
async def list_vocabulary_words(
    topic: str | None = Query(default=None),
    target_band: str | None = Query(default=None),
    due_only: bool = Query(default=False),
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[VocabularyWordResponse]:
    stmt = select(VocabularyWord).order_by(VocabularyWord.topic, VocabularyWord.word)
    if topic:
        stmt = stmt.where(VocabularyWord.topic == topic)
    if target_band:
        stmt = stmt.where(VocabularyWord.target_band == target_band)

    words = (await db.execute(stmt)).scalars().all()
    progress_by_word = await _load_user_progress_map(
        db, current_user.id if current_user is not None else None
    )

    now = datetime.now(timezone.utc)
    response: list[VocabularyWordResponse] = []
    for w in words:
        prog = progress_by_word.get(w.id)
        if due_only and not _is_due(prog, now):
            continue
        response.append(_build_word_response(w, prog, now))

    return response


@router.post("/words/{word_id}/review", response_model=ReviewWordResponse)
async def review_vocabulary_word(
    word_id: str,
    payload: ReviewWordRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> ReviewWordResponse:
    return await _apply_sm2_review(db, current_user.id, word_id, payload.rating)


# ---------------------------------------------------------------------------
# Authenticated Per-User Flashcards SM-2 Endpoints (/api/v1/flashcards)
# ---------------------------------------------------------------------------


@flashcards_router.get("/due", response_model=list[VocabularyWordResponse])
async def list_due_flashcards(
    topic: str | None = Query(default=None),
    target_band: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> list[VocabularyWordResponse]:
    stmt = select(VocabularyWord).order_by(VocabularyWord.topic, VocabularyWord.word)
    if topic:
        stmt = stmt.where(VocabularyWord.topic == topic)
    if target_band:
        stmt = stmt.where(VocabularyWord.target_band == target_band)

    words = (await db.execute(stmt)).scalars().all()
    progress_by_word = await _load_user_progress_map(db, current_user.id)

    now = datetime.now(timezone.utc)
    overdue_cards: list[tuple[datetime, VocabularyWordResponse]] = []
    unstudied_cards: list[VocabularyWordResponse] = []

    for w in words:
        prog = progress_by_word.get(w.id)
        if not _is_due(prog, now):
            continue
        item = _build_word_response(w, prog, now)
        if prog is not None:
            overdue_cards.append((_to_utc(prog.next_review_at), item))
        else:
            unstudied_cards.append(item)

    # Overdue / due studied cards first (earliest next_review_at first), then unstudied cards
    overdue_cards.sort(key=lambda pair: pair[0])
    ordered = [item for _, item in overdue_cards] + unstudied_cards
    return ordered[:limit]


@flashcards_router.post("/{vocab_id}/review", response_model=ReviewWordResponse)
async def review_flashcard(
    vocab_id: str,
    payload: FlashcardReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> ReviewWordResponse:
    return await _apply_sm2_review(db, current_user.id, vocab_id, payload.rating)


@flashcards_router.get("/stats", response_model=FlashcardStatsResponse)
async def get_flashcard_stats(
    current_user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
) -> FlashcardStatsResponse:
    words = (await db.execute(select(VocabularyWord))).scalars().all()
    progress_by_word = await _load_user_progress_map(db, current_user.id)

    now = datetime.now(timezone.utc)
    total_words = len(words)
    studied_count = 0
    mastered_count = 0
    due_today_count = 0

    topic_buckets: dict[str, dict[str, int]] = {}
    for w in words:
        bucket = topic_buckets.setdefault(
            w.topic, {"total": 0, "studied": 0, "mastered": 0, "due": 0}
        )
        bucket["total"] += 1

        prog = progress_by_word.get(w.id)
        if prog is not None:
            studied_count += 1
            bucket["studied"] += 1
        if _is_mastered(prog):
            mastered_count += 1
            bucket["mastered"] += 1
        if _is_due(prog, now):
            due_today_count += 1
            bucket["due"] += 1

    by_topic = [
        FlashcardTopicStats(
            topic=topic,
            total_words=counts["total"],
            studied_count=counts["studied"],
            mastered_count=counts["mastered"],
            due_count=counts["due"],
        )
        for topic, counts in sorted(topic_buckets.items())
    ]

    return FlashcardStatsResponse(
        total_words=total_words,
        studied_count=studied_count,
        mastered_count=mastered_count,
        due_today_count=due_today_count,
        by_topic=by_topic,
    )
