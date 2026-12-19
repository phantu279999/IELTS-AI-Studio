"""Pure Python IELTS Speaking Fluency Metrics Calculator.

Computes deterministic temporal fluency metrics directly from word-level
timestamps (`WordTimestamp`), without any LLM arithmetic.
"""

from __future__ import annotations

import re

from pydantic import BaseModel, Field

from .stt_provider import WordTimestamp

_SINGLE_WORD_FILLERS: frozenset[str] = frozenset(
    {"um", "uh", "er", "ah", "like", "actually", "basically"}
)
_MULTI_WORD_FILLERS: tuple[tuple[str, ...], ...] = (
    ("you", "know"),
)


class PauseEvent(BaseModel):
    start_ms: int
    end_ms: int
    duration_ms: int


class FluencyMetrics(BaseModel):
    word_count: int
    total_duration_sec: float
    speaking_time_sec: float
    speech_rate_wpm: float
    articulation_rate_wpm: float
    phonation_ratio: float
    pauses_over_0_5s: int
    pauses_over_1_0s: int
    pauses_over_2_0s: int
    pause_events: list[PauseEvent] = Field(default_factory=list)
    mean_length_of_run: float
    filler_word_count: int
    filler_words_found: dict[str, int] = Field(default_factory=dict)


def _clean_token(word: str) -> str:
    return re.sub(r"^[^A-Za-z0-9']+|[^A-Za-z0-9']+$", "", word).lower()


def compute_fluency_metrics(
    words: list[WordTimestamp],
    total_duration_ms: int | None = None,
) -> FluencyMetrics:
    """Compute objective IELTS fluency metrics from word-level timestamps."""
    if not words:
        total_sec = round(max(0, total_duration_ms or 0) / 1000.0, 3)
        return FluencyMetrics(
            word_count=0,
            total_duration_sec=total_sec,
            speaking_time_sec=0.0,
            speech_rate_wpm=0.0,
            articulation_rate_wpm=0.0,
            phonation_ratio=0.0,
            pauses_over_0_5s=0,
            pauses_over_1_0s=0,
            pauses_over_2_0s=0,
            pause_events=[],
            mean_length_of_run=0.0,
            filler_word_count=0,
            filler_words_found={},
        )

    ordered = sorted(words, key=lambda w: (w.start_ms, w.end_ms))
    word_count = len(ordered)

    inferred_end_ms = max(w.end_ms for w in ordered)
    total_ms = (
        total_duration_ms
        if (total_duration_ms is not None and total_duration_ms > 0)
        else max(1, inferred_end_ms)
    )
    total_duration_sec = round(total_ms / 1000.0, 3)

    pause_events: list[PauseEvent] = []
    pauses_over_0_5s = 0
    pauses_over_1_0s = 0
    pauses_over_2_0s = 0

    for idx in range(1, word_count):
        prev_word = ordered[idx - 1]
        curr_word = ordered[idx]
        gap_ms = curr_word.start_ms - prev_word.end_ms
        if gap_ms > 500:
            pause_events.append(
                PauseEvent(
                    start_ms=prev_word.end_ms,
                    end_ms=curr_word.start_ms,
                    duration_ms=gap_ms,
                )
            )
            pauses_over_0_5s += 1
            if gap_ms > 1000:
                pauses_over_1_0s += 1
            if gap_ms > 2000:
                pauses_over_2_0s += 1

    total_pause_ms = sum(p.duration_ms for p in pause_events)
    span_ms = max(1, ordered[-1].end_ms - ordered[0].start_ms)
    speaking_ms = max(1, min(total_ms, span_ms - total_pause_ms))
    speaking_time_sec = round(speaking_ms / 1000.0, 3)

    speech_rate_wpm = round((word_count / (total_ms / 60000.0)), 2) if total_ms > 0 else 0.0
    articulation_rate_wpm = round((word_count / (speaking_ms / 60000.0)), 2) if speaking_ms > 0 else 0.0
    phonation_ratio = round(min(1.0, speaking_ms / float(total_ms)), 4) if total_ms > 0 else 0.0

    # Mean length of run: average words per uninterrupted run between pauses > 500ms
    num_runs = pauses_over_0_5s + 1
    mean_length_of_run = round(word_count / float(num_runs), 2)

    # Filler word detection (single-word + multi-word)
    cleaned_tokens = [_clean_token(w.word) for w in ordered]
    filler_words_found: dict[str, int] = {}

    idx = 0
    while idx < len(cleaned_tokens):
        matched_multi = False
        for phrase in _MULTI_WORD_FILLERS:
            plen = len(phrase)
            if idx + plen <= len(cleaned_tokens) and tuple(cleaned_tokens[idx : idx + plen]) == phrase:
                key = " ".join(phrase)
                filler_words_found[key] = filler_words_found.get(key, 0) + 1
                idx += plen
                matched_multi = True
                break
        if matched_multi:
            continue

        tok = cleaned_tokens[idx]
        if tok in _SINGLE_WORD_FILLERS:
            filler_words_found[tok] = filler_words_found.get(tok, 0) + 1
        idx += 1

    filler_word_count = sum(filler_words_found.values())

    return FluencyMetrics(
        word_count=word_count,
        total_duration_sec=total_duration_sec,
        speaking_time_sec=speaking_time_sec,
        speech_rate_wpm=speech_rate_wpm,
        articulation_rate_wpm=articulation_rate_wpm,
        phonation_ratio=phonation_ratio,
        pauses_over_0_5s=pauses_over_0_5s,
        pauses_over_1_0s=pauses_over_1_0s,
        pauses_over_2_0s=pauses_over_2_0s,
        pause_events=pause_events,
        mean_length_of_run=mean_length_of_run,
        filler_word_count=filler_word_count,
        filler_words_found=filler_words_found,
    )
