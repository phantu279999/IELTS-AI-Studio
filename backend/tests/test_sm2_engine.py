from datetime import datetime, timedelta, timezone

from app.engines.sm2_engine import SM2Rating, review_card


class TestSM2Engine:
    def test_good_progression_1_6_then_ef_scaled(self):
        t0 = datetime(2026, 1, 1, 12, 0, 0, tzinfo=timezone.utc)

        r1 = review_card(SM2Rating.GOOD, repetitions=0, ease_factor=2.5, interval_days=0, now=t0)
        assert r1.repetitions == 1
        assert r1.interval_days == 1
        assert r1.quality == 4
        assert r1.next_review_at == t0 + timedelta(days=1)

        r2 = review_card(
            SM2Rating.GOOD,
            repetitions=r1.repetitions,
            ease_factor=r1.ease_factor,
            interval_days=r1.interval_days,
            now=r1.next_review_at,
        )
        assert r2.repetitions == 2
        assert r2.interval_days == 6
        assert r2.next_review_at == r1.next_review_at + timedelta(days=6)

        r3 = review_card(
            SM2Rating.GOOD,
            repetitions=r2.repetitions,
            ease_factor=r2.ease_factor,
            interval_days=r2.interval_days,
            now=r2.next_review_at,
        )
        assert r3.repetitions == 3
        assert r3.interval_days == round(6 * r2.ease_factor)
        assert r3.next_review_at == r2.next_review_at + timedelta(days=r3.interval_days)

    def test_again_resets_repetitions_and_interval(self):
        now = datetime(2026, 2, 10, 8, 0, 0, tzinfo=timezone.utc)
        res = review_card(SM2Rating.AGAIN, repetitions=5, ease_factor=2.5, interval_days=45, now=now)
        assert res.repetitions == 0
        assert res.interval_days == 1
        assert res.quality < 3
        assert res.next_review_at == now + timedelta(days=1)

    def test_hard_and_easy_adjust_ease_factor(self):
        now = datetime(2026, 3, 1, 9, 0, 0, tzinfo=timezone.utc)

        res_hard = review_card(SM2Rating.HARD, repetitions=0, ease_factor=2.5, interval_days=0, now=now)
        assert res_hard.repetitions == 1
        assert res_hard.ease_factor < 2.5
        assert res_hard.ease_factor >= 1.3
        assert res_hard.quality == 3

        res_easy = review_card(SM2Rating.EASY, repetitions=0, ease_factor=2.5, interval_days=0, now=now)
        assert res_easy.repetitions == 1
        assert res_easy.ease_factor > 2.5
        assert res_easy.quality == 5

    def test_ease_factor_never_drops_below_minimum_1_3(self):
        now = datetime(2026, 4, 1, 0, 0, 0, tzinfo=timezone.utc)
        ef = 2.5
        reps = 0
        interval = 0
        for _ in range(25):
            res = review_card(SM2Rating.AGAIN, repetitions=reps, ease_factor=ef, interval_days=interval, now=now)
            assert res.ease_factor >= 1.3
            ef = res.ease_factor
            reps = res.repetitions
            interval = res.interval_days

        assert ef >= 1.3

        for _ in range(25):
            res = review_card(SM2Rating.HARD, repetitions=reps, ease_factor=ef, interval_days=interval, now=now)
            assert res.ease_factor >= 1.3
            ef = res.ease_factor
            reps = res.repetitions
            interval = res.interval_days

        assert ef >= 1.3
