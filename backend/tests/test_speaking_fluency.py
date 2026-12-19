import pytest

from app.engines.fluency_metrics import compute_fluency_metrics
from app.engines.stt_provider import WordTimestamp


class TestComputeFluencyMetrics:
    def test_empty_word_list_edge_case(self):
        metrics = compute_fluency_metrics([], total_duration_ms=0)
        assert metrics.word_count == 0
        assert metrics.total_duration_sec == 0.0
        assert metrics.speaking_time_sec == 0.0
        assert metrics.speech_rate_wpm == 0.0
        assert metrics.articulation_rate_wpm == 0.0
        assert metrics.phonation_ratio == 0.0
        assert metrics.pauses_over_0_5s == 0
        assert metrics.pauses_over_1_0s == 0
        assert metrics.pauses_over_2_0s == 0
        assert metrics.pause_events == []
        assert metrics.mean_length_of_run == 0.0
        assert metrics.filler_word_count == 0
        assert metrics.filler_words_found == {}

    def test_speech_rate_pauses_mlr_and_fillers(self):
        # Construct 10 words spanning 10,000 ms (10.0 sec) with exact gaps:
        # Run 1 (3 words): "I", "um", "enjoy" -> 0-400, 450-800, 850-1200
        # Pause 1: 1200 -> 1900 = 700ms (> 0.5s, <= 1.0s)
        # Run 2 (2 words): "reading", "books" -> 1900-2300, 2350-2700
        # Pause 2: 2700 -> 4000 = 1300ms (> 0.5s, > 1.0s, <= 2.0s)
        # Run 3 (3 words): "uh", "like", "novels" -> 4000-4300, 4350-4700, 4750-5200
        # Pause 3: 5200 -> 7600 = 2400ms (> 0.5s, > 1.0s, > 2.0s)
        # Run 4 (2 words): "every", "evening" -> 7600-8800, 8900-10000
        words = [
            WordTimestamp(word="I", start_ms=0, end_ms=400, confidence=0.95),
            WordTimestamp(word="um", start_ms=450, end_ms=800, confidence=0.90),
            WordTimestamp(word="enjoy", start_ms=850, end_ms=1200, confidence=0.94),
            WordTimestamp(word="reading", start_ms=1900, end_ms=2300, confidence=0.93),
            WordTimestamp(word="books", start_ms=2350, end_ms=2700, confidence=0.92),
            WordTimestamp(word="uh", start_ms=4000, end_ms=4300, confidence=0.88),
            WordTimestamp(word="like", start_ms=4350, end_ms=4700, confidence=0.91),
            WordTimestamp(word="novels", start_ms=4750, end_ms=5200, confidence=0.95),
            WordTimestamp(word="every", start_ms=7600, end_ms=8800, confidence=0.96),
            WordTimestamp(word="evening", start_ms=8900, end_ms=10000, confidence=0.97),
        ]

        metrics = compute_fluency_metrics(words, total_duration_ms=10000)

        assert metrics.word_count == 10
        assert metrics.total_duration_sec == pytest.approx(10.0, abs=0.05)

        # Speech rate = 10 words / (10/60 min) = 60.0 wpm
        assert metrics.speech_rate_wpm == pytest.approx(60.0, abs=0.5)

        # Speaking time excludes long pauses (700+1300+2400 = 4400ms), so speaking_time < total_duration
        assert 0.0 < metrics.speaking_time_sec < metrics.total_duration_sec
        assert metrics.articulation_rate_wpm > metrics.speech_rate_wpm
        assert 0.0 < metrics.phonation_ratio < 1.0

        # Pause counts: 3 pauses > 0.5s, 2 pauses > 1.0s, 1 pause > 2.0s
        assert metrics.pauses_over_0_5s == 3
        assert metrics.pauses_over_1_0s == 2
        assert metrics.pauses_over_2_0s == 1
        assert len(metrics.pause_events) == 3
        assert [p.duration_ms for p in metrics.pause_events] == [700, 1300, 2400]

        # Mean Length of Run: runs of lengths [3, 2, 3, 2] -> mean = 2.5
        assert metrics.mean_length_of_run == pytest.approx(2.5, abs=0.05)

        # Filler words: "um", "uh", "like" -> 3 total
        assert metrics.filler_word_count == 3
        assert metrics.filler_words_found.get("um") == 1
        assert metrics.filler_words_found.get("uh") == 1
        assert metrics.filler_words_found.get("like") == 1
