import pytest

from app.engines.answer_engine import (
    QuestionRule,
    grade_objective_section,
    grade_question,
    normalize_answer,
    raw_to_band,
)


class TestNormalizationAndBasicRules:
    def test_normalize_whitespace_and_punctuation(self):
        assert normalize_answer("  Central   Library. ") == "central library"
        assert normalize_answer("  'University' ! ") == "university"
        assert normalize_answer("Library", case_sensitive=True) == "Library"
        assert normalize_answer("Library", case_sensitive=False) == "library"

    def test_case_sensitivity(self):
        rule_insensitive = QuestionRule(
            question_id="q1",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=["Library"],
            case_sensitive=False,
        )
        assert grade_question("library", rule_insensitive).is_correct is True
        assert grade_question("LIBRARY", rule_insensitive).is_correct is True

        rule_sensitive = QuestionRule(
            question_id="q1",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=["Library"],
            case_sensitive=True,
        )
        assert grade_question("Library", rule_sensitive).is_correct is True
        res = grade_question("library", rule_sensitive)
        assert res.is_correct is False

    def test_extra_whitespace_and_punctuation_accepted(self):
        rule = QuestionRule(
            question_id="q2",
            question_number=2,
            question_type="fill_blank",
            accepted_answers=["student card"],
        )
        assert grade_question("   student   card.  ", rule).is_correct is True
        assert grade_question("Student card!", rule).is_correct is True

    def test_empty_answer_marked_wrong(self):
        rule = QuestionRule(
            question_id="q3",
            question_number=3,
            question_type="fill_blank",
            accepted_answers=["library"],
        )
        res = grade_question("   ", rule)
        assert res.is_correct is False
        assert res.failure_reason == "empty"

    @pytest.mark.parametrize(
        "expected,typo",
        [
            ("library", "libary"),
            ("environment", "enviroment"),
            ("receive", "recieve"),
            ("accommodation", "accomodation"),
            ("definitely", "definately"),
        ],
    )
    def test_typos_must_be_marked_wrong_no_fuzzy_pass(self, expected, typo):
        rule = QuestionRule(
            question_id="q_typo",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=[expected],
        )
        res = grade_question(typo, rule)
        assert res.is_correct is False
        assert res.failure_reason == "mismatch"


class TestSingularPluralAndVariants:
    @pytest.mark.parametrize(
        "accepted,user_ans",
        [
            ("book", "books"),
            ("books", "book"),
            ("box", "boxes"),
            ("city", "cities"),
        ],
    )
    def test_plural_allowed_when_enabled(self, accepted, user_ans):
        rule = QuestionRule(
            question_id="q_pl",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=[accepted],
            allow_plural=True,
        )
        assert grade_question(user_ans, rule).is_correct is True

    def test_plural_rejected_when_disabled(self):
        rule = QuestionRule(
            question_id="q_pl_off",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=["book"],
            allow_plural=False,
        )
        assert grade_question("books", rule).is_correct is False
        assert grade_question("book", rule).is_correct is True

    def test_accepted_variants(self):
        rule = QuestionRule(
            question_id="q_var",
            question_number=4,
            question_type="tfng",
            accepted_answers=["NOT GIVEN", "NG"],
        )
        assert grade_question("not given", rule).is_correct is True
        assert grade_question("ng", rule).is_correct is True
        assert grade_question("false", rule).is_correct is False


class TestWordAndNumberLimits:
    def test_word_limit_exceeded(self):
        rule = QuestionRule(
            question_id="q_wl",
            question_number=5,
            question_type="fill_blank",
            accepted_answers=["library", "central library"],
            max_words=1,
        )
        res_ok = grade_question("library", rule)
        assert res_ok.is_correct is True

        res_over = grade_question("central library", rule)
        assert res_over.is_correct is False
        assert res_over.failure_reason == "word_limit_exceeded"

    def test_number_limit_exceeded(self):
        rule = QuestionRule(
            question_id="q_nl",
            question_number=6,
            question_type="fill_blank",
            accepted_answers=["15", "15 20"],
            max_words=2,
            max_numbers=1,
        )
        assert grade_question("15", rule).is_correct is True
        res_over = grade_question("15 20", rule)
        assert res_over.is_correct is False
        assert res_over.failure_reason == "word_limit_exceeded"


class TestUkUsSpellingAndNumberEquivalence:
    @pytest.mark.parametrize(
        "uk,us",
        [
            ("colour", "color"),
            ("centre", "center"),
            ("programme", "program"),
            ("travelling", "traveling"),
            ("organise", "organize"),
        ],
    )
    def test_uk_us_spelling_bidirectional(self, uk, us):
        rule_uk = QuestionRule(
            question_id="q_uk",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=[uk],
            allow_uk_us_spelling=True,
        )
        assert grade_question(us, rule_uk).is_correct is True

        rule_us = QuestionRule(
            question_id="q_us",
            question_number=2,
            question_type="fill_blank",
            accepted_answers=[us],
            allow_uk_us_spelling=True,
        )
        assert grade_question(uk, rule_us).is_correct is True

    def test_uk_us_spelling_disabled(self):
        rule = QuestionRule(
            question_id="q_no_ukus",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=["colour"],
            allow_uk_us_spelling=False,
        )
        assert grade_question("color", rule).is_correct is False

    @pytest.mark.parametrize(
        "digit_form,word_form",
        [
            ("2", "two"),
            ("15", "fifteen"),
            ("1st", "first"),
        ],
    )
    def test_number_word_equivalence_bidirectional(self, digit_form, word_form):
        rule_digit = QuestionRule(
            question_id="q_num1",
            question_number=1,
            question_type="fill_blank",
            accepted_answers=[digit_form],
            allow_number_word_equiv=True,
        )
        assert grade_question(word_form, rule_digit).is_correct is True

        rule_word = QuestionRule(
            question_id="q_num2",
            question_number=2,
            question_type="fill_blank",
            accepted_answers=[word_form],
            allow_number_word_equiv=True,
        )
        assert grade_question(digit_form, rule_word).is_correct is True


class TestRawToBandAndSectionGrading:
    @pytest.mark.parametrize(
        "skill,test_format",
        [
            ("listening", "academic"),
            ("reading", "academic"),
            ("reading", "general_training"),
        ],
    )
    def test_band_tables_monotonic_and_half_band_steps(self, skill, test_format):
        prev = 0.0
        for raw in range(0, 41):
            band = raw_to_band(raw, skill=skill, test_format=test_format)
            assert 0.0 <= band <= 9.0
            assert (band * 2).is_integer(), f"Band {band} is not in 0.5 increments"
            assert band >= prev, f"Non-monotonic band at raw={raw} ({skill}/{test_format})"
            prev = band
        assert raw_to_band(40, skill=skill, test_format=test_format) == 9.0
        assert raw_to_band(0, skill=skill, test_format=test_format) == 0.0

    def test_reading_academic_vs_general_training_differ(self):
        # General Training requires higher raw scores for the same band than Academic
        assert raw_to_band(30, "reading", "academic") == 7.0
        assert raw_to_band(30, "reading", "general_training") < raw_to_band(30, "reading", "academic")
        assert raw_to_band(23, "reading", "general_training") < raw_to_band(23, "reading", "academic")
        assert raw_to_band(35, "reading", "general_training") <= raw_to_band(35, "reading", "academic")

    def test_listening_key_thresholds(self):
        assert raw_to_band(39, "listening") == 9.0
        assert raw_to_band(35, "listening") == 8.0
        assert raw_to_band(30, "listening") == 7.0
        assert raw_to_band(23, "listening") == 6.0

    def test_grade_objective_section_metadata_and_scaling(self):
        rules = [
            QuestionRule(question_id="q1", question_number=1, question_type="fill_blank", accepted_answers=["colour"]),
            QuestionRule(question_id="q2", question_number=2, question_type="fill_blank", accepted_answers=["15"]),
            QuestionRule(question_id="q3", question_number=3, question_type="mcq", accepted_answers=["B"]),
            QuestionRule(question_id="q4", question_number=4, question_type="tfng", accepted_answers=["TRUE"]),
        ]
        answers = {
            "q1": "color",
            "q2": "fifteen",
            "q3": "b",
            "q4": "FALSE",
        }
        result = grade_objective_section(answers=answers, rules=rules, skill="reading", test_format="academic")
        assert result.raw_score == 3
        assert result.total_questions == 4
        assert result.scaled_raw_40 == 30
        assert result.band_score == raw_to_band(30, "reading", "academic")
        assert result.is_official is False
        assert result.score_label == "AI Estimated Band Score"
        assert len(result.details) == 4
        assert sum(1 for d in result.details if d.is_correct) == 3
