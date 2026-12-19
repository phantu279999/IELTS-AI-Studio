"""Deterministic IELTS Answer Engine for Listening and Reading sections.

Strictly deterministic (no LLM calls): handles text normalization, word/number
limit validation, UK/US spelling equivalence, number/word/currency/time
equivalence, singular/plural tolerance, and official-style IELTS raw-to-band
conversion tables.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Literal

from pydantic import BaseModel, Field


class QuestionRule(BaseModel):
    question_id: str
    question_number: int
    question_type: str  # "fill_blank" | "mcq" | "tfng" | "matching"
    accepted_answers: list[str]
    case_sensitive: bool = False
    allow_plural: bool = False
    allow_uk_us_spelling: bool = True
    allow_number_word_equiv: bool = True
    max_words: int | None = None
    max_numbers: int | None = None


class QuestionGradeResult(BaseModel):
    question_id: str
    question_number: int
    user_answer: str
    normalized_user_answer: str
    is_correct: bool
    matched_answer: str | None = None
    failure_reason: str | None = None  # e.g. "word_limit_exceeded", "mismatch", "empty"


class SectionGradeResult(BaseModel):
    skill: Literal["listening", "reading"]
    test_format: Literal["academic", "general_training"] = "academic"
    raw_score: int
    total_questions: int
    scaled_raw_40: int
    band_score: float
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    details: list[QuestionGradeResult] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# British <-> American English spelling equivalence (65+ common IELTS pairs)
# ---------------------------------------------------------------------------

UK_US_SPELLING_PAIRS: list[tuple[str, str]] = [
    # -our / -or
    ("colour", "color"),
    ("colours", "colors"),
    ("coloured", "colored"),
    ("colourful", "colorful"),
    ("behaviour", "behavior"),
    ("behaviours", "behaviors"),
    ("behavioural", "behavioral"),
    ("favour", "favor"),
    ("favours", "favors"),
    ("favourite", "favorite"),
    ("favourites", "favorites"),
    ("neighbour", "neighbor"),
    ("neighbours", "neighbors"),
    ("neighbourhood", "neighborhood"),
    ("labour", "labor"),
    ("harbour", "harbor"),
    ("humour", "humor"),
    ("honour", "honor"),
    ("flavour", "flavor"),
    ("odour", "odor"),
    ("rumour", "rumor"),
    ("splendour", "splendor"),
    ("tumour", "tumor"),
    ("vapour", "vapor"),
    ("vigour", "vigor"),
    ("armour", "armor"),
    # -re / -er
    ("centre", "center"),
    ("centres", "centers"),
    ("theatre", "theater"),
    ("theatres", "theaters"),
    ("metre", "meter"),
    ("metres", "meters"),
    ("kilometre", "kilometer"),
    ("kilometres", "kilometers"),
    ("centimetre", "centimeter"),
    ("centimetres", "centimeters"),
    ("millimetre", "millimeter"),
    ("millimetres", "millimeters"),
    ("litre", "liter"),
    ("litres", "liters"),
    ("fibre", "fiber"),
    ("fibres", "fibers"),
    ("calibre", "caliber"),
    ("sombre", "somber"),
    ("spectre", "specter"),
    ("lustre", "luster"),
    ("meagre", "meager"),
    # -ise / -ize and -yse / -yze
    ("organise", "organize"),
    ("organised", "organized"),
    ("organising", "organizing"),
    ("organisation", "organization"),
    ("organisations", "organizations"),
    ("recognise", "recognize"),
    ("recognised", "recognized"),
    ("realise", "realize"),
    ("realised", "realized"),
    ("analyse", "analyze"),
    ("analysed", "analyzed"),
    ("paralyse", "paralyze"),
    ("apologise", "apologize"),
    ("characterise", "characterize"),
    ("criticise", "criticize"),
    ("emphasise", "emphasize"),
    ("finalise", "finalize"),
    ("generalise", "generalize"),
    ("industrialise", "industrialize"),
    ("maximise", "maximize"),
    ("minimise", "minimize"),
    ("modernise", "modernize"),
    ("prioritise", "prioritize"),
    ("specialise", "specialize"),
    ("summarise", "summarize"),
    ("utilise", "utilize"),
    ("visualise", "visualize"),
    ("civilisation", "civilization"),
    ("globalisation", "globalization"),
    ("urbanisation", "urbanization"),
    # Doubled 'l'
    ("travelling", "traveling"),
    ("travelled", "traveled"),
    ("traveller", "traveler"),
    ("travellers", "travelers"),
    ("cancelled", "canceled"),
    ("cancelling", "canceling"),
    ("labelled", "labeled"),
    ("labelling", "labeling"),
    ("modelling", "modeling"),
    ("modelled", "modeled"),
    ("counsellor", "counselor"),
    ("jewellery", "jewelry"),
    ("woollen", "woolen"),
    ("marvellous", "marvelous"),
    ("enrolment", "enrollment"),
    ("fulfil", "fulfill"),
    ("skilful", "skillful"),
    # Other high-frequency IELTS pairs
    ("programme", "program"),
    ("programmes", "programs"),
    ("catalogue", "catalog"),
    ("catalogues", "catalogs"),
    ("dialogue", "dialog"),
    ("prologue", "prolog"),
    ("licence", "license"),
    ("licences", "licenses"),
    ("defence", "defense"),
    ("offence", "offense"),
    ("pretence", "pretense"),
    ("practise", "practice"),
    ("grey", "gray"),
    ("cheque", "check"),
    ("cheques", "checks"),
    ("tyre", "tire"),
    ("tyres", "tires"),
    ("kerb", "curb"),
    ("draught", "draft"),
    ("plough", "plow"),
    ("mould", "mold"),
    ("storey", "story"),
    ("pyjamas", "pajamas"),
    ("aeroplane", "airplane"),
    ("aluminium", "aluminum"),
    ("archaeology", "archeology"),
    ("encyclopaedia", "encyclopedia"),
    ("manoeuvre", "maneuver"),
    ("paediatric", "pediatric"),
    ("sceptic", "skeptic"),
    ("sceptical", "skeptical"),
    ("aesthetic", "esthetic"),
    ("ageing", "aging"),
    ("artefact", "artifact"),
    ("artefacts", "artifacts"),
    ("cosy", "cozy"),
    ("doughnut", "donut"),
    ("yoghurt", "yogurt"),
    ("sulphur", "sulfur"),
]

# Map both UK -> US and keep US -> US so every pair canonicalizes identically.
UK_TO_US_MAP: dict[str, str] = {uk: us for uk, us in UK_US_SPELLING_PAIRS}
US_TO_UK_MAP: dict[str, str] = {us: uk for uk, us in UK_US_SPELLING_PAIRS}


# ---------------------------------------------------------------------------
# Number / Ordinal / Currency / Time Equivalence Maps
# ---------------------------------------------------------------------------

_ONES: dict[str, int] = {
    "zero": 0,
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
}

_TENS: dict[str, int] = {
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
}


def _build_number_word_map() -> dict[str, str]:
    mapping: dict[str, str] = {}
    for word, num in _ONES.items():
        mapping[word] = str(num)
    for tens_word, tens_val in _TENS.items():
        mapping[tens_word] = str(tens_val)
        for ones_word, ones_val in _ONES.items():
            if 1 <= ones_val <= 9:
                val = str(tens_val + ones_val)
                mapping[f"{tens_word}-{ones_word}"] = val
                mapping[f"{tens_word} {ones_word}"] = val
    mapping["one hundred"] = "100"
    mapping["a hundred"] = "100"
    mapping["hundred"] = "100"
    return mapping


NUMBER_WORDS_TO_DIGITS: dict[str, str] = _build_number_word_map()

ORDINAL_WORDS_TO_DIGITS: dict[str, str] = {
    "first": "1st",
    "second": "2nd",
    "third": "3rd",
    "fourth": "4th",
    "fifth": "5th",
    "sixth": "6th",
    "seventh": "7th",
    "eighth": "8th",
    "ninth": "9th",
    "tenth": "10th",
    "eleventh": "11th",
    "twelfth": "12th",
    "thirteenth": "13th",
    "fourteenth": "14th",
    "fifteenth": "15th",
    "sixteenth": "16th",
    "seventeenth": "17th",
    "eighteenth": "18th",
    "nineteenth": "19th",
    "twentieth": "20th",
}

# Pre-compile regexes sorted longest-first so "twenty one" matches before "twenty"
_NUMBER_WORD_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in sorted(NUMBER_WORDS_TO_DIGITS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)

_ORDINAL_WORD_PATTERN = re.compile(
    r"\b(" + "|".join(re.escape(k) for k in sorted(ORDINAL_WORDS_TO_DIGITS, key=len, reverse=True)) + r")\b",
    re.IGNORECASE,
)

_IRREGULAR_PLURALS: dict[str, str] = {
    "buses": "bus",
    "children": "child",
    "people": "person",
    "men": "man",
    "women": "woman",
    "feet": "foot",
    "teeth": "tooth",
    "mice": "mouse",
    "geese": "goose",
    "leaves": "leaf",
    "lives": "life",
    "knives": "knife",
    "shelves": "shelf",
    "halves": "half",
    "wolves": "wolf",
    "analyses": "analysis",
    "criteria": "criterion",
    "phenomena": "phenomenon",
}

# Token classifier for IELTS word/number counting
_NUMBER_TOKEN_RE = re.compile(
    r"^(?:[$£€]\s*)?\d+(?:[.,:/]\d+)*(?:%|st|nd|rd|th)?$",
    re.IGNORECASE,
)


# ---------------------------------------------------------------------------
# Normalization & Canonicalization Helpers
# ---------------------------------------------------------------------------

def normalize_answer(text: str, case_sensitive: bool = False) -> str:
    """Normalize a raw IELTS answer string deterministically.

    - Normalizes Unicode punctuation (smart quotes, apostrophes, dashes).
    - Collapses internal whitespace and normalizes hyphen/currency/percent spacing.
    - Strips leading/trailing punctuation while preserving currency symbols and '%'.
    - Lowercases unless `case_sensitive=True`.
    """
    if not text:
        return ""

    s = unicodedata.normalize("NFKC", text)

    # Normalize apostrophes and dashes
    s = s.replace("\u2018", "'").replace("\u2019", "'").replace("`", "'")
    s = s.replace("\u2013", "-").replace("\u2014", "-").replace("\u2212", "-")
    s = s.replace("\u201c", '"').replace("\u201d", '"')

    # Collapse whitespace
    s = re.sub(r"\s+", " ", s).strip()

    # Strip leading/trailing punctuation and whitespace (keep $, £, €, %)
    s = s.strip(" \t\n\r.,!?;:\"'()[]{}…")

    # Normalize spacing around hyphens between word characters: "well - known" -> "well-known"
    s = re.sub(r"(?<=\w)\s*-\s*(?=\w)", "-", s)

    # Normalize currency spacing: "$ 15" -> "$15", "£ 20" -> "£20", "€ 10" -> "€10"
    s = re.sub(r"([$£€])\s+(\d)", r"\1\2", s)

    # Normalize percent spacing: "15 %" -> "15%"
    s = re.sub(r"(\d)\s+%", r"\1%", s)

    # Collapse any residual internal spaces
    s = re.sub(r"\s+", " ", s).strip()

    if not case_sensitive:
        s = s.lower()

    return s


def _count_words_and_numbers(normalized_text: str) -> tuple[int, int]:
    """Count (word_count, number_count) following IELTS conventions.

    Hyphenated words (e.g. 'part-time') count as 1 word.
    Numeric tokens (e.g. '20', '$20', '15%', '9:30', '1st') count as 1 number.
    """
    if not normalized_text:
        return (0, 0)

    tokens = normalized_text.split()
    words = 0
    numbers = 0
    for token in tokens:
        cleaned = token.strip(".,!?;:\"'()[]{}")
        if not cleaned:
            continue
        if _NUMBER_TOKEN_RE.match(cleaned):
            numbers += 1
        else:
            words += 1
    return (words, numbers)


def _canonicalize_uk_us(text: str, case_sensitive: bool = False) -> str:
    """Canonicalize UK/US spelling variants word-by-word."""
    if not text:
        return text

    def _replace_word(match: re.Match[str]) -> str:
        word = match.group(0)
        lower = word.lower()
        if lower in UK_TO_US_MAP:
            replacement = UK_TO_US_MAP[lower]
            if case_sensitive:
                if word.isupper():
                    return replacement.upper()
                if word[0].isupper():
                    return replacement.capitalize()
            return replacement
        return word

    return re.sub(r"[A-Za-z]+", _replace_word, text)


def _canonicalize_numbers_and_formats(text: str) -> str:
    """Canonicalize number words, ordinals, currency expressions, percentages, and times."""
    if not text:
        return text

    s = text

    # 1. Spelled-out ordinals -> 1st..20th
    s = _ORDINAL_WORD_PATTERN.sub(lambda m: ORDINAL_WORDS_TO_DIGITS[m.group(0).lower()], s)

    # 2. Spelled-out cardinal numbers -> 0..100
    s = _NUMBER_WORD_PATTERN.sub(lambda m: NUMBER_WORDS_TO_DIGITS[m.group(0).lower()], s)

    # 3. Currency words -> canonical symbol form
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*(?:us\s+)?dollars?\b", r"$\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(?:usd)\s*(\d+(?:\.\d+)?)\b", r"$\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*(?:usd)\b", r"$\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*pounds?\b", r"£\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(?:gbp)\s*(\d+(?:\.\d+)?)\b", r"£\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*euros?\b", r"€\1", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(?:eur)\s*(\d+(?:\.\d+)?)\b", r"€\1", s, flags=re.IGNORECASE)

    # 4. Percentage words -> %
    s = re.sub(r"\b(\d+(?:\.\d+)?)\s*(?:percent|per\s+cent)\b", r"\1%", s, flags=re.IGNORECASE)

    # 5. Time formats: 09:30, 9.30, 09.30, 9:30am, 9.30 a.m. -> 9:30 / 9:30 am
    def _norm_time(m: re.Match[str]) -> str:
        hour = str(int(m.group(1)))
        minute = m.group(2)
        ampm = m.group(3)
        if ampm:
            ampm_clean = ampm.replace(".", "").lower()
            return f"{hour}:{minute} {ampm_clean}"
        return f"{hour}:{minute}"

    s = re.sub(
        r"\b0?([0-9]|1[0-9]|2[0-3])[:.]([0-5][0-9])(?:\s*(a\.?m\.?|p\.?m\.?))?\b",
        _norm_time,
        s,
        flags=re.IGNORECASE,
    )

    return re.sub(r"\s+", " ", s).strip()


def _singularize_token(word: str) -> str:
    """Deterministically convert a plural English noun token to its singular form."""
    lower = word.lower()
    if lower in _IRREGULAR_PLURALS:
        base = _IRREGULAR_PLURALS[lower]
        return base if word.islower() else base.capitalize()

    if len(word) <= 2:
        return word

    if lower.endswith("ies") and len(word) > 3:
        return word[:-3] + ("Y" if word[-3:].isupper() else "y")
    if lower.endswith(("ches", "shes", "xes", "zes", "sses")):
        return word[:-2]
    if lower.endswith("oes") and len(word) > 3:
        return word[:-2]
    if lower.endswith("s") and not lower.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def _canonicalize_plural(text: str) -> str:
    """Singularize each alphabetic word in text for plural-tolerant comparison."""
    return re.sub(r"[A-Za-z]+", lambda m: _singularize_token(m.group(0)), text)


def _canonicalize_for_rule(normalized_text: str, rule: QuestionRule) -> str:
    """Apply all enabled equivalence canonicalizations for a given QuestionRule."""
    s = normalized_text
    if rule.allow_number_word_equiv:
        s = _canonicalize_numbers_and_formats(s)
    if rule.allow_uk_us_spelling:
        s = _canonicalize_uk_us(s, case_sensitive=rule.case_sensitive)
    if rule.allow_plural:
        s = _canonicalize_plural(s)
        # Re-apply UK/US after singularizing (e.g., "colours" -> "colour" -> "color")
        if rule.allow_uk_us_spelling:
            s = _canonicalize_uk_us(s, case_sensitive=rule.case_sensitive)
    return s


# ---------------------------------------------------------------------------
# Grading Functions
# ---------------------------------------------------------------------------

def grade_question(user_answer: str, rule: QuestionRule) -> QuestionGradeResult:
    """Grade a single objective IELTS question deterministically."""
    raw_user = user_answer or ""
    normalized_user = normalize_answer(raw_user, case_sensitive=rule.case_sensitive)

    if not normalized_user:
        return QuestionGradeResult(
            question_id=rule.question_id,
            question_number=rule.question_number,
            user_answer=raw_user,
            normalized_user_answer=normalized_user,
            is_correct=False,
            matched_answer=None,
            failure_reason="empty",
        )

    # Check word and number limits
    word_count, number_count = _count_words_and_numbers(normalized_user)
    if rule.max_numbers is not None:
        if number_count > rule.max_numbers:
            return QuestionGradeResult(
                question_id=rule.question_id,
                question_number=rule.question_number,
                user_answer=raw_user,
                normalized_user_answer=normalized_user,
                is_correct=False,
                matched_answer=None,
                failure_reason="word_limit_exceeded",
            )
        if rule.max_words is not None and word_count > rule.max_words:
            return QuestionGradeResult(
                question_id=rule.question_id,
                question_number=rule.question_number,
                user_answer=raw_user,
                normalized_user_answer=normalized_user,
                is_correct=False,
                matched_answer=None,
                failure_reason="word_limit_exceeded",
            )
    elif rule.max_words is not None:
        if (word_count + number_count) > rule.max_words:
            return QuestionGradeResult(
                question_id=rule.question_id,
                question_number=rule.question_number,
                user_answer=raw_user,
                normalized_user_answer=normalized_user,
                is_correct=False,
                matched_answer=None,
                failure_reason="word_limit_exceeded",
            )

    # For MCQ options submitted as "B. The reception desk" or "B) ...", extract option letter
    mcq_letter: str | None = None
    if rule.question_type == "mcq":
        m = re.match(r"^\s*([A-Za-z])\s*[.):]\s+", raw_user)
        if m:
            mcq_letter = normalize_answer(m.group(1), case_sensitive=rule.case_sensitive)

    canonical_user = _canonicalize_for_rule(normalized_user, rule)

    for accepted in rule.accepted_answers:
        normalized_accepted = normalize_answer(accepted, case_sensitive=rule.case_sensitive)
        if not normalized_accepted:
            continue

        # Direct normalized match (or MCQ option letter match)
        if normalized_user == normalized_accepted or (
            mcq_letter is not None and mcq_letter == normalized_accepted
        ):
            return QuestionGradeResult(
                question_id=rule.question_id,
                question_number=rule.question_number,
                user_answer=raw_user,
                normalized_user_answer=mcq_letter if (mcq_letter == normalized_accepted) else normalized_user,
                is_correct=True,
                matched_answer=accepted,
                failure_reason=None,
            )

        # Canonicalized equivalence match
        canonical_accepted = _canonicalize_for_rule(normalized_accepted, rule)
        if canonical_user == canonical_accepted:
            return QuestionGradeResult(
                question_id=rule.question_id,
                question_number=rule.question_number,
                user_answer=raw_user,
                normalized_user_answer=normalized_user,
                is_correct=True,
                matched_answer=accepted,
                failure_reason=None,
            )

    return QuestionGradeResult(
        question_id=rule.question_id,
        question_number=rule.question_number,
        user_answer=raw_user,
        normalized_user_answer=normalized_user,
        is_correct=False,
        matched_answer=None,
        failure_reason="mismatch",
    )


# ---------------------------------------------------------------------------
# Official-Style IELTS Band Conversion Tables (0-40 -> 0.0-9.0)
# ---------------------------------------------------------------------------

_LISTENING_THRESHOLDS: list[tuple[int, float]] = [
    (39, 9.0),
    (37, 8.5),
    (35, 8.0),
    (32, 7.5),
    (30, 7.0),
    (26, 6.5),
    (23, 6.0),
    (18, 5.5),
    (16, 5.0),
    (13, 4.5),
    (10, 4.0),
    (8, 3.5),
    (6, 3.0),
    (4, 2.5),
    (3, 2.0),
    (2, 1.5),
    (1, 1.0),
    (0, 0.0),
]

_READING_ACADEMIC_THRESHOLDS: list[tuple[int, float]] = [
    (39, 9.0),
    (37, 8.5),
    (35, 8.0),
    (33, 7.5),
    (30, 7.0),
    (27, 6.5),
    (23, 6.0),
    (19, 5.5),
    (15, 5.0),
    (13, 4.5),
    (10, 4.0),
    (8, 3.5),
    (6, 3.0),
    (4, 2.5),
    (3, 2.0),
    (2, 1.5),
    (1, 1.0),
    (0, 0.0),
]

_READING_GENERAL_TRAINING_THRESHOLDS: list[tuple[int, float]] = [
    (40, 9.0),
    (39, 8.5),
    (37, 8.0),
    (36, 7.5),
    (34, 7.0),
    (32, 6.5),
    (30, 6.0),
    (27, 5.5),
    (23, 5.0),
    (19, 4.5),
    (15, 4.0),
    (12, 3.5),
    (9, 3.0),
    (6, 2.5),
    (4, 2.0),
    (2, 1.5),
    (1, 1.0),
    (0, 0.0),
]


def raw_to_band(
    raw_score_40: int,
    skill: Literal["listening", "reading"],
    test_format: Literal["academic", "general_training"] = "academic",
) -> float:
    """Convert an IELTS raw score (0-40) into an IELTS band score (0.0-9.0).

    Uses separate official-style tables for Listening, Academic Reading,
    and General Training Reading.
    """
    clamped = max(0, min(40, int(raw_score_40)))

    if skill == "listening":
        table = _LISTENING_THRESHOLDS
    elif skill == "reading":
        table = (
            _READING_GENERAL_TRAINING_THRESHOLDS
            if test_format == "general_training"
            else _READING_ACADEMIC_THRESHOLDS
        )
    else:
        raise ValueError(f"Unsupported skill for raw_to_band: {skill!r}")

    for min_raw, band in table:
        if clamped >= min_raw:
            return band
    return 0.0


def grade_objective_section(
    answers: dict[str, str],
    rules: list[QuestionRule],
    skill: Literal["listening", "reading"],
    test_format: Literal["academic", "general_training"] = "academic",
) -> SectionGradeResult:
    """Grade an entire Listening or Reading section deterministically."""
    details: list[QuestionGradeResult] = []
    for rule in rules:
        user_answer = answers.get(rule.question_id, "") or ""
        details.append(grade_question(user_answer, rule))

    raw_score = sum(1 for item in details if item.is_correct)
    total_questions = len(rules)

    if total_questions == 0:
        scaled_raw_40 = 0
    elif total_questions == 40:
        scaled_raw_40 = raw_score
    else:
        scaled_raw_40 = round(raw_score / total_questions * 40)

    band_score = raw_to_band(scaled_raw_40, skill=skill, test_format=test_format)

    return SectionGradeResult(
        skill=skill,
        test_format=test_format,
        raw_score=raw_score,
        total_questions=total_questions,
        scaled_raw_40=scaled_raw_40,
        band_score=band_score,
        is_official=False,
        score_label="AI Estimated Band Score",
        details=details,
    )
