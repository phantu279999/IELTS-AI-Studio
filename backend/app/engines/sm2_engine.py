"""SM-2 Spaced Repetition Engine for the Vocabulary Hub.

Implements the standard SuperMemo-2 (SM-2) algorithm with deterministic
quality mapping, ease factor floor (1.3), and UTC timestamp scheduling.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from enum import Enum

from pydantic import BaseModel


class SM2Rating(str, Enum):
    AGAIN = "again"
    HARD = "hard"
    GOOD = "good"
    EASY = "easy"


class SM2State(BaseModel):
    repetitions: int = 0
    ease_factor: float = 2.5
    interval_days: int = 0
    next_review_at: datetime


class SM2ReviewResult(BaseModel):
    repetitions: int
    ease_factor: float
    interval_days: int
    next_review_at: datetime
    quality: int


_RATING_TO_QUALITY: dict[SM2Rating, int] = {
    SM2Rating.AGAIN: 1,
    SM2Rating.HARD: 3,
    SM2Rating.GOOD: 4,
    SM2Rating.EASY: 5,
}


def review_card(
    rating: SM2Rating,
    repetitions: int = 0,
    ease_factor: float = 2.5,
    interval_days: int = 0,
    now: datetime | None = None,
) -> SM2ReviewResult:
    """Compute the next SM-2 scheduling state after a flashcard review.

    Quality mapping:
        - again -> 1 (resets repetitions to 0, interval to 1 day)
        - hard  -> 3
        - good  -> 4
        - easy  -> 5

    Ease factor update (standard SM-2):
        EF' = max(1.3, EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))

    Interval progression (when q >= 3):
        - repetition 1 -> 1 day
        - repetition 2 -> 6 days
        - repetition >= 3 -> round(prev_interval * EF')
    """
    resolved_rating = rating if isinstance(rating, SM2Rating) else SM2Rating(rating)
    quality = _RATING_TO_QUALITY[resolved_rating]

    # Standard SM-2 ease factor update with 1.3 minimum floor
    delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)
    new_ease_factor = round(max(1.3, ease_factor + delta), 4)

    if quality < 3:
        new_repetitions = 0
        new_interval_days = 1
    else:
        new_repetitions = repetitions + 1
        if new_repetitions == 1:
            new_interval_days = 1
        elif new_repetitions == 2:
            new_interval_days = 6
        else:
            base_interval = max(1, interval_days)
            new_interval_days = max(1, round(base_interval * new_ease_factor))

    review_time = now if now is not None else datetime.now(timezone.utc)
    next_review_at = review_time + timedelta(days=new_interval_days)

    return SM2ReviewResult(
        repetitions=new_repetitions,
        ease_factor=new_ease_factor,
        interval_days=new_interval_days,
        next_review_at=next_review_at,
        quality=quality,
    )
