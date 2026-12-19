"""Multi-stage & Anti-hallucination IELTS Writing Scoring Pipeline.

Architecture:
    - Stage 1: Extract structured PromptRequirements from the task prompt.
    - Stage 2: Score each of the 4 IELTS criteria independently via LLMProvider
               with strict Pydantic v2 schema validation, plus generate minimal
               and upgraded revisions.
    - Stage 3: Deterministic anti-hallucination & consistency verification:
               - Verifies exact substring offsets for every CriterionIssue
                 (repairs shifted offsets; drops hallucinated issues).
               - Enforces word-count penalties & severe Task Achievement caps.
               - Checks inter-criterion score spread (> 2.5) and confidence
                 thresholds (< 0.6 -> needs_manual_review = True).
               - Computes task_band and overall_band strictly in Python using
                 Decimal IELTS 0.5 rounding (never trusting LLM arithmetic).
"""

from __future__ import annotations

import asyncio
import base64
import json
import re
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Literal, TypeVar

import httpx
from pydantic import BaseModel, Field

from .skills import skill, ROOT
from .gemini_provider import GeminiLLMProvider
from .llm_base import (
    LLMProvider,
    LLMRetryExhaustedError,
    LLMUsageStats,
    MediaPart,
    invoke_llm_json,
)

CriterionName = Literal[
    "task_achievement",
    "coherence_cohesion",
    "lexical_resource",
    "grammatical_range_accuracy",
]

CRITERIA_ORDER: tuple[CriterionName, ...] = (
    "task_achievement",
    "coherence_cohesion",
    "lexical_resource",
    "grammatical_range_accuracy",
)

TModel = TypeVar("TModel", bound=BaseModel)


# ---------------------------------------------------------------------------
# Pydantic v2 Schemas (Contract Section 2.2)
# ---------------------------------------------------------------------------

class CriterionIssue(BaseModel):
    criterion: CriterionName
    start_offset: int
    end_offset: int
    original: str
    replacement: str
    explanation_vi: str
    category: str = ""
    severity: Literal["minor", "moderate", "major"] = "moderate"


class Dimension(BaseModel):
    name: str
    level: int = Field(ge=1, le=5)
    reason_vi: str
    quote: str


class Coverage(BaseModel):
    status: Literal["met", "partial", "missing", "unverified"]
    quote: str
    suggestion_vi: str


class CriterionScore(BaseModel):
    dimensions: list[Dimension] = Field(default_factory=list)
    criterion: CriterionName
    band: float = Field(ge=0, le=9, allow_inf_nan=False)  # 0.0 - 9.0 in 0.5 increments
    summary_vi: str
    strengths: list[str]
    weaknesses: list[str]
    issues: list[CriterionIssue]


class PromptRequirements(BaseModel):
    task_number: int = Field(ge=1, le=2)
    prompt_type: str
    required_elements: list[str]
    checks: list[Coverage] = Field(default_factory=list)
    min_words: int
    expected_register: str


class VisualCheck(BaseModel):
    figure: int = Field(ge=1, le=3)
    verdict: Literal["supported", "mismatch", "missing", "uncertain"]
    quote: str
    evidence_vi: str = Field(min_length=1)


class TaskScoringResult(BaseModel):
    visual_checks: list[VisualCheck] = Field(default_factory=list)
    visual_status: Literal["none", "checked", "review", "unavailable"] = "none"
    question: str = ""
    task_number: Literal[1, 2]
    word_count: int
    prompt_requirements: PromptRequirements
    criteria: list[CriterionScore]
    task_band: float  # Computed strictly in Python
    minimal_revision: str
    upgraded_revision: str
    consistency_warnings: list[str]
    dropped_hallucinated_issues: int


class WritingScoringOutput(BaseModel):
    task1: TaskScoringResult | None = None
    task2: TaskScoringResult | None = None
    overall_band: float  # Computed strictly in Python: (T1 + 2*T2)/3 rounded to 0.5
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    confidence: float  # 0.0 - 1.0
    needs_manual_review: bool = False
    model_version: str
    prompt_version: str
    rubric_version: str
    processing_time_ms: int
    evidence: dict[str, Any] = Field(default_factory=dict)


class _RevisionBundle(BaseModel):
    """Internal schema for generating minimal and upgraded essay revisions."""

    minimal_revision: str
    upgraded_revision: str


class _Assessment(BaseModel):
    prompt_requirements: PromptRequirements
    criteria: list[CriterionScore]


class _VisualAssessment(_Assessment):
    visual_checks: list[VisualCheck] = Field(min_length=1)


class _BatchedWritingTaskEvaluation(BaseModel):
    """Single-request batched schema for Groq Free Tier (8,000 TPM) efficiency."""

    prompt_requirements: PromptRequirements
    criteria: list[CriterionScore]
    minimal_revision: str
    upgraded_revision: str


# ---------------------------------------------------------------------------
# Pure Python Math Helpers (NEVER let LLM calculate totals)
# ---------------------------------------------------------------------------

_WORD_RE = re.compile(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*")


def count_words(text: str) -> int:
    """Count words in an IELTS essay deterministically."""
    if not text or not text.strip():
        return 0
    return len(_WORD_RE.findall(text))


def round_ielts_band(score: float) -> float:
    """Round a numeric score to the nearest IELTS 0.5 band using Decimal.

    Examples:
        6.125 -> 6.0
        6.25  -> 6.5
        6.625 -> 6.5
        6.75  -> 7.0
    Clamped to [0.0, 9.0].
    """
    dec = Decimal(str(score))
    if dec <= Decimal("0.0"):
        return 0.0
    if dec >= Decimal("9.0"):
        return 9.0
    doubled = dec * Decimal("2")
    rounded_half = doubled.quantize(Decimal("1"), rounding=ROUND_HALF_UP) / Decimal("2")
    return float(rounded_half)


def calculate_task_band(criteria_bands: list[float]) -> float:
    """Compute a single task band as the mean of criteria bands rounded to 0.5."""
    if not criteria_bands:
        return 0.0
    total = sum((Decimal(str(b)) for b in criteria_bands), Decimal("0"))
    avg = total / Decimal(len(criteria_bands))
    return round_ielts_band(float(avg))


def calculate_writing_overall_band(
    task1_band: float | None,
    task2_band: float | None,
) -> float:
    """Compute overall IELTS Writing band: (Task1 + 2 * Task2) / 3 rounded to 0.5.

    If only one task is provided, returns that task's rounded band.
    """
    if task1_band is not None and task2_band is not None:
        t1 = Decimal(str(task1_band))
        t2 = Decimal(str(task2_band))
        weighted = (t1 + Decimal("2") * t2) / Decimal("3")
        return round_ielts_band(float(weighted))
    if task1_band is not None:
        return round_ielts_band(task1_band)
    if task2_band is not None:
        return round_ielts_band(task2_band)
    return 0.0


# ---------------------------------------------------------------------------
# LLM Provider Implementations (LLMProvider base lives in .llm_base)
# ---------------------------------------------------------------------------


def _extract_block(text: str, tag: str) -> str:
    pattern = rf"<<<{tag}>>>\n?(.*?)\n?<<<END_{tag}>>>"
    match = re.search(pattern, text, flags=re.DOTALL)
    return match.group(1) if match else ""


def _extract_meta(text: str, key: str, default: str = "") -> str:
    match = re.search(rf"^{re.escape(key)}:\s*(.+)$", text, flags=re.MULTILINE)
    return match.group(1).strip() if match else default


class MockLLMProvider(LLMProvider):
    provider_name = "mock"
    """Deterministic, zero-cost LLM provider for local dev, CI, and offline evaluation.

    Inspects the actual submitted essay text to produce realistic IELTS rubric
    assessments with guaranteed exact character offsets into the essay.
    """

    def __init__(self, model_version: str = "mock-ielts-v1") -> None:
        self.model_version = model_version

    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema: type[BaseModel],
        *,
        thinking_budget: int | None = None,
        media_parts: list[MediaPart] | None = None,
        temperature: float = 0.2,
    ) -> BaseModel:
        essay = _extract_block(user_prompt, "ESSAY") or user_prompt
        prompt = _extract_block(user_prompt, "PROMPT") or ""
        task_num_raw = _extract_meta(user_prompt, "TASK_NUMBER", "2")
        task_number: Literal[1, 2] = 1 if task_num_raw == "1" else 2

        if schema is PromptRequirements:
            return self._mock_prompt_requirements(task_number, prompt)

        if schema is CriterionScore:
            criterion_raw = _extract_meta(user_prompt, "CRITERION", "task_achievement")
            criterion: CriterionName = (
                criterion_raw
                if criterion_raw in CRITERIA_ORDER
                else "task_achievement"
            )  # type: ignore[assignment]
            return self._mock_criterion_score(criterion, task_number, essay)

        if schema is _RevisionBundle:
            return self._mock_revisions(essay, task_number)

        raise ValueError(f"MockLLMProvider does not support schema {schema.__name__}")

    def _mock_prompt_requirements(
        self,
        task_number: Literal[1, 2],
        prompt: str,
    ) -> PromptRequirements:
        lower = prompt.lower()
        if task_number == 1:
            if any(k in lower for k in ("map", "layout", "plan")):
                prompt_type = "map_comparison"
            elif any(k in lower for k in ("process", "diagram", "cycle", "stages")):
                prompt_type = "process_diagram"
            elif any(k in lower for k in ("letter", "write to")):
                prompt_type = "gt_letter"
            else:
                prompt_type = "academic_chart_report"
            return PromptRequirements(
                task_number=1,
                prompt_type=prompt_type,
                required_elements=[
                    "Clear overview summarizing main trends or key features",
                    "Accurate data selection and meaningful comparisons",
                    "Logical grouping of information without personal opinion",
                ],
                min_words=150,
                expected_register="formal_academic" if prompt_type != "gt_letter" else "semi_formal",
            )

        if "advantages" in lower and "disadvantages" in lower:
            prompt_type = "advantages_disadvantages"
            elements = [
                "Clear thesis statement addressing both advantages and disadvantages",
                "Balanced body paragraphs with concrete examples",
                "Coherent conclusion summarizing your overall stance",
            ]
        elif "discuss both" in lower:
            prompt_type = "discussion_essay"
            elements = [
                "Balanced exploration of both viewpoints",
                "Clear personal position stated and supported",
                "Developed reasoning with relevant examples",
            ]
        elif any(k in lower for k in ("problem", "solution", "cause")):
            prompt_type = "problem_solution"
            elements = [
                "Identification of key causes or problems",
                "Practical and well-explained solutions",
                "Clear logical progression from problem to solution",
            ]
        else:
            prompt_type = "opinion_essay"
            elements = [
                "Clear position on the prompt maintained throughout",
                "Well-developed supporting arguments with examples",
                "Concise conclusion reinforcing the main thesis",
            ]

        return PromptRequirements(
            task_number=2,
            prompt_type=prompt_type,
            required_elements=elements,
            min_words=250,
            expected_register="formal_academic",
        )

    def _compute_base_band(self, essay: str, task_number: Literal[1, 2]) -> float:
        words = _WORD_RE.findall(essay)
        wc = len(words)
        min_words = 150 if task_number == 1 else 250
        unique_ratio = (len({w.lower() for w in words}) / wc) if wc else 0.0
        sentences = [s.strip() for s in re.split(r"[.!?]+", essay) if s.strip()]
        avg_sent_len = (wc / len(sentences)) if sentences else 0.0

        score = 5.5
        if wc >= min_words:
            score += 0.5
        elif wc < min_words * 0.6:
            score -= 1.0
        if unique_ratio >= 0.55 and wc >= 80:
            score += 0.5
        if avg_sent_len >= 14:
            score += 0.5
        if re.search(
            r"\b(however|moreover|furthermore|consequently|whereas|although|nevertheless)\b",
            essay,
            flags=re.IGNORECASE,
        ):
            score += 0.5

        return round_ielts_band(max(4.0, min(8.0, score)))

    def _find_pattern_issues(
        self,
        essay: str,
        criterion: CriterionName,
        patterns: list[tuple[str, str, str, Literal["minor", "moderate", "major"]]],
        max_issues: int = 3,
    ) -> list[CriterionIssue]:
        issues: list[CriterionIssue] = []
        used_spans: list[tuple[int, int]] = []

        for regex, replacement, explanation_vi, severity in patterns:
            for match in re.finditer(regex, essay, flags=re.IGNORECASE):
                start, end = match.start(), match.end()
                if any(not (end <= s or start >= e) for s, e in used_spans):
                    continue
                original = essay[start:end]
                if not original:
                    continue
                issues.append(
                    CriterionIssue(
                        criterion=criterion,
                        start_offset=start,
                        end_offset=end,
                        original=original,
                        replacement=replacement,
                        explanation_vi=explanation_vi,
                        severity=severity,
                    )
                )
                used_spans.append((start, end))
                if len(issues) >= max_issues:
                    return issues
        return issues

    def _fallback_issue(
        self,
        essay: str,
        criterion: CriterionName,
    ) -> list[CriterionIssue]:
        """Always provide a grounded real substring from the essay if no rule pattern matched."""
        match = re.search(r"\S+(?:\s+\S+){0,4}", essay)
        if not match:
            return []
        start, end = match.start(), match.end()
        original = essay[start:end]
        explanations: dict[CriterionName, str] = {
            "task_achievement": "Có thể diễn đạt mở đầu trực tiếp và học thuật hơn để nhấn mạnh luận điểm chính.",
            "coherence_cohesion": "Nên bổ sung từ nối mạch lạc hơn để tăng tính liên kết giữa các ý.",
            "lexical_resource": "Có thể thay thế bằng collocation học thuật chuẩn IELTS để nâng band Từ vựng.",
            "grammatical_range_accuracy": "Có thể kết hợp mệnh đề quan hệ hoặc cấu trúc phức tạp hơn tại vị trí này.",
        }
        return [
            CriterionIssue(
                criterion=criterion,
                start_offset=start,
                end_offset=end,
                original=original,
                replacement=original,
                explanation_vi=explanations[criterion],
                severity="minor",
            )
        ]

    def _mock_criterion_score(
        self,
        criterion: CriterionName,
        task_number: Literal[1, 2],
        essay: str,
    ) -> CriterionScore:
        base = self._compute_base_band(essay, task_number)

        if criterion == "lexical_resource":
            patterns: list[tuple[str, str, str, Literal["minor", "moderate", "major"]]] = [
                (
                    r"\bvery good\b",
                    "highly effective",
                    "Tránh cụm từ thông dụng 'very good'; dùng 'highly effective' hoặc 'beneficial' để tăng tính học thuật.",
                    "moderate",
                ),
                (
                    r"\bvery bad\b",
                    "detrimental",
                    "Thay 'very bad' bằng tính từ học thuật như 'detrimental' hoặc 'adverse'.",
                    "moderate",
                ),
                (
                    r"\bvery important\b",
                    "crucial",
                    "Dùng 'crucial' hoặc 'pivotal' thay cho 'very important' để tránh lặp từ 'very'.",
                    "minor",
                ),
                (
                    r"\ba lot of\b",
                    "a considerable number of",
                    "Cụm 'a lot of' mang sắc thái văn nói; nên thay bằng 'a considerable number of' hoặc 'numerous'.",
                    "moderate",
                ),
                (
                    r"\blots of\b",
                    "numerous",
                    "'Lots of' quá thân mật cho IELTS Writing; thay bằng 'numerous' hoặc 'a wide range of'.",
                    "moderate",
                ),
                (
                    r"\bthings\b",
                    "factors",
                    "Từ 'things' quá chung chung; thay bằng danh từ cụ thể hơn như 'factors' hoặc 'aspects'.",
                    "minor",
                ),
                (
                    r"\bkids\b",
                    "children",
                    "Dùng 'children' thay cho 'kids' để đảm bảo văn phong học thuật.",
                    "moderate",
                ),
                (
                    r"\bgood\b",
                    "beneficial",
                    "Có thể nâng cấp từ 'good' thành 'beneficial' hoặc 'advantageous' tùy ngữ cảnh.",
                    "minor",
                ),
            ]
            issues = self._find_pattern_issues(essay, criterion, patterns) or self._fallback_issue(essay, criterion)
            band = round_ielts_band(base - (0.5 if len(issues) >= 2 else 0.0))
            return CriterionScore(
                criterion=criterion,
                band=band,
                summary_vi="Vốn từ đủ để diễn đạt ý chính nhưng vẫn còn một số cụm từ phổ thông cần nâng cấp lên collocation học thuật.",
                strengths=["Sử dụng từ vựng phù hợp với chủ đề bài viết."],
                weaknesses=["Cần đa dạng hóa từ đồng nghĩa và hạn chế cụm từ văn nói."],
                issues=issues,
            )

        if criterion == "grammatical_range_accuracy":
            patterns = [
                (
                    r"\bdon't\b",
                    "do not",
                    "Tránh viết tắt 'don't' trong bài luận học thuật; viết đầy đủ 'do not'.",
                    "moderate",
                ),
                (
                    r"\bcan't\b",
                    "cannot",
                    "Tránh viết tắt 'can't' trong IELTS Writing; viết đầy đủ 'cannot'.",
                    "moderate",
                ),
                (
                    r"\bwon't\b",
                    "will not",
                    "Tránh viết tắt 'won't' trong văn phong học thuật; viết đầy đủ 'will not'.",
                    "moderate",
                ),
                (
                    r"\bit's\b",
                    "it is",
                    "Viết đầy đủ 'it is' thay vì dạng rút gọn 'it's'.",
                    "minor",
                ),
                (
                    r"\bisn't\b",
                    "is not",
                    "Viết đầy đủ 'is not' thay vì dạng rút gọn 'isn't'.",
                    "minor",
                ),
                (
                    r"\bthere is many\b",
                    "there are many",
                    "Lỗi hòa hợp chủ ngữ - động từ: danh từ số nhiều cần dùng 'there are many'.",
                    "major",
                ),
                (
                    r"\bmore better\b",
                    "much better",
                    "Lỗi so sánh hơn kép ('more better'); dùng 'much better' hoặc 'significantly more effective'.",
                    "major",
                ),
            ]
            issues = self._find_pattern_issues(essay, criterion, patterns) or self._fallback_issue(essay, criterion)
            band = round_ielts_band(base - (0.5 if any(i.severity == "major" for i in issues) else 0.0))
            return CriterionScore(
                criterion=criterion,
                band=band,
                summary_vi="Cấu trúc câu nhìn chung rõ nghĩa, nhưng cần mở rộng thêm câu phức, mệnh đề quan hệ và tránh viết tắt.",
                strengths=["Kiểm soát tốt cấu trúc câu đơn và câu ghép cơ bản."],
                weaknesses=["Cần tăng tần suất sử dụng câu phức và đảm bảo văn phong không viết tắt."],
                issues=issues,
            )

        if criterion == "coherence_cohesion":
            patterns = [
                (
                    r"(?:^|(?<=[.!?]\s))But\b",
                    "However,",
                    "Hạn chế mở đầu câu bằng 'But' trong bài học thuật; thay bằng 'However,' hoặc 'Nevertheless,'.",
                    "minor",
                ),
                (
                    r"(?:^|(?<=[.!?]\s))And\b",
                    "Furthermore,",
                    "Thay 'And' ở đầu câu bằng từ nối học thuật như 'Furthermore,' hoặc 'In addition,'.",
                    "minor",
                ),
                (
                    r"(?:^|(?<=[.!?]\s))So\b",
                    "Consequently,",
                    "Thay 'So' ở đầu câu bằng 'Consequently,' hoặc 'Therefore,' để tăng tính mạch lạc.",
                    "minor",
                ),
                (
                    r"\bAlso,\b",
                    "Moreover,",
                    "Nâng cấp 'Also,' bằng 'Moreover,' hoặc 'In addition,' để đa dạng hóa từ nối.",
                    "minor",
                ),
            ]
            issues = self._find_pattern_issues(essay, criterion, patterns) or self._fallback_issue(essay, criterion)
            band = round_ielts_band(base)
            return CriterionScore(
                criterion=criterion,
                band=band,
                summary_vi="Bố cục đoạn văn có logic rõ ràng; có thể cải thiện sự chuyển ý mượt mà hơn bằng các cụm liên kết học thuật.",
                strengths=["Các đoạn văn có sự phân chia ý tương đối rõ ràng."],
                weaknesses=["Một số từ nối còn đơn giản hoặc lặp lại ở đầu câu."],
                issues=issues,
            )

        # task_achievement
        patterns = [
            (
                r"\bI think\b",
                "It is arguable that",
                "Hạn chế lặp cụm 'I think'; sử dụng cấu trúc khách quan hơn như 'It is arguable that' hoặc 'From my perspective'.",
                "minor",
            ),
            (
                r"\betc\.",
                "and related factors",
                "Tránh dùng 'etc.' trong IELTS Writing; hãy liệt kê cụ thể hoặc dùng 'and similar aspects'.",
                "moderate",
            ),
            (
                r"\band so on\b",
                "and other relevant factors",
                "Cụm 'and so on' mang tính văn nói và thiếu cụ thể; hãy diễn đạt trọn ý hơn.",
                "moderate",
            ),
        ]
        issues = self._find_pattern_issues(essay, criterion, patterns) or self._fallback_issue(essay, criterion)
        wc = count_words(essay)
        min_words = 150 if task_number == 1 else 250
        band = round_ielts_band(base - (0.5 if wc < min_words else 0.0))
        return CriterionScore(
            criterion=criterion,
            band=band,
            summary_vi="Bài viết bám sát yêu cầu đề bài và trình bày được quan điểm chính; cần phát triển ví dụ sâu và cụ thể hơn.",
            strengths=["Trả lời đúng trọng tâm câu hỏi của đề bài."],
            weaknesses=["Một số luận điểm cần thêm dẫn chứng cụ thể để đạt band 7.0+."],
            issues=issues,
        )

    def _mock_revisions(self, essay: str, task_number: Literal[1, 2]) -> _RevisionBundle:
        minimal = essay.strip()
        replacements = [
            (r"\bvery good\b", "highly effective"),
            (r"\bvery bad\b", "detrimental"),
            (r"\bvery important\b", "crucial"),
            (r"\ba lot of\b", "a considerable number of"),
            (r"\blots of\b", "numerous"),
            (r"\bdon't\b", "do not"),
            (r"\bcan't\b", "cannot"),
            (r"\bwon't\b", "will not"),
            (r"\bit's\b", "it is"),
            (r"\bisn't\b", "is not"),
            (r"\bthere is many\b", "there are many"),
            (r"\bkids\b", "children"),
        ]
        for pattern, repl in replacements:
            minimal = re.sub(pattern, repl, minimal, flags=re.IGNORECASE)

        if task_number == 1:
            upgraded_prefix = "Overall, the data reveals several notable trends and significant contrasts across the categories. "
        else:
            upgraded_prefix = "From a broader perspective, this issue merits careful consideration due to its far-reaching implications. "

        upgraded = f"{upgraded_prefix}{minimal}"
        return _RevisionBundle(
            minimal_revision=minimal,
            upgraded_revision=upgraded,
        )


class OpenAIProvider(LLMProvider):
    """Async OpenAI Chat Completions provider with strict JSON + Pydantic v2 validation."""

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        base_url: str = "https://api.openai.com/v1",
        timeout: float = 60.0,
        provider_name: str = "openai",
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.provider_name = provider_name
        self.model_version = f"{provider_name}:{model}"
        self.reset_usage_stats()

    provider_name = "openai"

    def reset_usage_stats(self):
        self._usage = LLMUsageStats(provider=self.provider_name, actual_provider=self.provider_name, actual_model_version=self.model_version)

    def get_usage_stats(self):
        return self._usage.model_copy()

    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema: type[BaseModel],
        *,
        thinking_budget: int | None = None,
        media_parts: list[MediaPart] | None = None,
        temperature: float = 0.2,
    ) -> BaseModel:
        schema_json = json.dumps(schema.model_json_schema(), ensure_ascii=False)
        full_system = (
            f"{system_prompt}\n\n"
            "Return ONLY a valid JSON object matching this JSON Schema:\n"
            f"{schema_json}"
        )

        payload = {
            "model": self.model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": full_system},
                {"role": "user", "content": user_prompt},
            ],
        }
        images = [m for m in media_parts or [] if m.mime_type.startswith("image/")]
        if images:
            content = [{"type": "text", "text": user_prompt}]
            for m in images:
                url = f"data:{m.mime_type};base64," + base64.b64encode(m.data).decode("ascii")
                content.append({"type": "image_url", "image_url": {"url": url}})
            payload["messages"][1]["content"] = content
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=self.timeout) as client:
            from app.production import reserve_call
            await reserve_call()
            response = await client.post(
                f"{self.base_url}/chat/completions",
                headers=headers,
                json=payload,
            )
            response.raise_for_status()
            data = response.json()

        usage = data.get("usage") or {}
        self._usage.call_count += 1
        self._usage.prompt_token_count += usage.get("prompt_tokens", 0)
        self._usage.cached_token_count += (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0)
        self._usage.candidates_token_count += usage.get("completion_tokens", 0)
        self._usage.total_token_count += usage.get("total_tokens", 0)
        content = data["choices"][0]["message"]["content"]
        return schema.model_validate_json(content)


class GeminiProvider(GeminiLLMProvider):
    """Backward-compatible alias for `GeminiLLMProvider` (powered by `google-genai`)."""


# ---------------------------------------------------------------------------
# Anti-Hallucination & Offset Verification Helpers
# ---------------------------------------------------------------------------

def _find_closest_substring(essay: str, target: str, preferred_start: int) -> int:
    """Locate the occurrence of `target` in `essay` closest to `preferred_start`."""
    if not target:
        return -1
    best_idx = -1
    best_dist: int | None = None
    search_from = 0
    while True:
        idx = essay.find(target, search_from)
        if idx == -1:
            break
        dist = abs(idx - preferred_start)
        if best_dist is None or dist < best_dist:
            best_dist = dist
            best_idx = idx
        search_from = idx + 1
    return best_idx


def _verify_and_repair_issues(
    essay: str,
    issues: list[CriterionIssue],
) -> tuple[list[CriterionIssue], int, int]:
    """Verify every CriterionIssue against the exact essay text.

    Returns:
        (verified_issues, dropped_hallucinated_count, repaired_offset_count)
    """
    verified: list[CriterionIssue] = []
    dropped = 0
    repaired = 0
    essay_len = len(essay)

    for issue in issues:
        if not issue.original:
            dropped += 1
            continue

        # Exact offset match
        if (
            0 <= issue.start_offset < issue.end_offset <= essay_len
            and essay[issue.start_offset:issue.end_offset] == issue.original
        ):
            verified.append(issue)
            continue

        # Attempt offset repair if the exact original substring exists in the essay
        located = _find_closest_substring(essay, issue.original, issue.start_offset)
        if located != -1:
            repaired += 1
            verified.append(
                issue.model_copy(
                    update={
                        "start_offset": located,
                        "end_offset": located + len(issue.original),
                    }
                )
            )
        else:
            dropped += 1

    return verified, dropped, repaired


# ---------------------------------------------------------------------------
# Multi-Stage Writing Scoring Pipeline
# ---------------------------------------------------------------------------

class WritingScoringPipeline:
    """Orchestrates the 3-stage IELTS Writing evaluation pipeline."""

    def __init__(
        self,
        provider: LLMProvider | None = None,
        rubric_version: str = "ielts-writing-v1",
        prompt_version: str = "writing-prompt-v1",
        thinking_budget: int | None = 2048,
        lazy: bool = False,
        vision: LLMProvider | None = None,
        figures: list[MediaPart] | None = None,
        chart_type: str = "auto",
        external_chart: bool = False,
        prompts: dict[int, tuple[str, str]] | None = None,
    ) -> None:
        self.provider: LLMProvider = provider or MockLLMProvider()
        self.lazy = lazy
        self.vision = vision
        self.figures = figures or []
        self.chart_type = chart_type
        self.external_chart = external_chart
        self.prompts = prompts or {}
        self.rubric_version = rubric_version
        self.prompt_version = prompt_version
        self.thinking_budget = thinking_budget

    async def _score_single_task(
        self,
        task_number: Literal[1, 2],
        prompt: str,
        essay: str,
    ) -> tuple[TaskScoringResult, dict[str, Any]]:
        min_words = 150 if task_number == 1 else 250
        word_count = count_words(essay)

        visual_checks = []
        visual_status = "none"
        figures = self.figures if task_number == 1 else []
        if figures or (self.external_chart and task_number == 1):
            visual_status = "unavailable"
        instructions, version = self.prompts.get(task_number) or skill(task_number)
        if self.provider.provider_name in {"groq", "gemini", "openai", "auto"} or self.provider.prefer_batched_rubric:
            schema = _Assessment if self.lazy else _BatchedWritingTaskEvaluation
            mode = ("Only assess. Omit both revisions, even if requested above." if self.lazy
                    else "Also return minimal_revision and upgraded_revision in English.")
            data = dict(task_number=task_number, min_words=min_words, question=prompt, essay=essay)
            batched = None
            if figures and self.vision:
                visual_prompt = (ROOT / "visual.txt").read_text(encoding="utf8")
                try:
                    batched = await invoke_llm_json(
                        self.vision, system_prompt=instructions + "\n" + mode + "\n" + visual_prompt,
                        user_prompt=json.dumps(dict(**data, chart_type=self.chart_type,
                                                    figure_count=len(figures)), ensure_ascii=False),
                        media_parts=figures, schema=_VisualAssessment,
                    )
                    if (not isinstance(batched, _VisualAssessment)
                        or batched.prompt_requirements.task_number != 1
                        or sorted(c.criterion for c in batched.criteria) != sorted(CRITERIA_ORDER)):
                        raise ValueError("Incomplete visual response")
                    for check in batched.visual_checks:
                        if check.figure > len(figures) or (check.quote and check.quote not in essay):
                            continue
                        if check.verdict in ("supported", "mismatch") and not check.quote.strip():
                            continue
                        visual_checks.append(check)
                    covered = {x.figure for x in visual_checks}
                    visual_status = ("checked" if len(covered) == len(figures)
                                     and not any(x.verdict == "uncertain" for x in visual_checks)
                                     and len(visual_checks) == len(batched.visual_checks) else "review")
                except Exception:
                    # Preserve language feedback when a vision model rejects images.
                    batched = None
                    visual_checks = []
                    visual_status = "unavailable"
            if batched is None:
                if visual_status == "unavailable":
                    mode += " No source image available. Evaluate language only. Never claim to have checked data."
                batched = await invoke_llm_json(
                    self.provider, system_prompt=instructions + "\n" + mode,
                    user_prompt=json.dumps(data, ensure_ascii=False),
                    schema=schema, thinking_budget=self.thinking_budget,
                )
                assert isinstance(batched, schema)
            prompt_requirements = batched.prompt_requirements
            raw_criteria = list(batched.criteria)
            revisions = _RevisionBundle(
                minimal_revision=getattr(batched, "minimal_revision", ""),
                upgraded_revision=getattr(batched, "upgraded_revision", ""),
            )
        else:
            # Stage 1: Extract PromptRequirements
            stage1_user_prompt = (
                f"TASK_NUMBER: {task_number}\n"
                f"PROMPT:\n<<<PROMPT>>>\n{prompt}\n<<<END_PROMPT>>>\n"
            )
            prompt_requirements = await invoke_llm_json(
                self.provider,
                system_prompt=(
                    "You are an IELTS Writing examiner. Extract the prompt requirements "
                    "for this IELTS Writing task."
                ),
                user_prompt=stage1_user_prompt,
                schema=PromptRequirements,
                thinking_budget=0,
            )
            assert isinstance(prompt_requirements, PromptRequirements)

            # Stage 2: Score all 4 criteria independently + generate revisions
            async def _score_criterion(criterion: CriterionName) -> CriterionScore:
                criterion_user_prompt = (
                    f"TASK_NUMBER: {task_number}\n"
                    f"CRITERION: {criterion}\n"
                    f"PROMPT:\n<<<PROMPT>>>\n{prompt}\n<<<END_PROMPT>>>\n"
                    f"ESSAY:\n<<<ESSAY>>>\n{essay}\n<<<END_ESSAY>>>\n"
                )
                result = await invoke_llm_json(
                    self.provider,
                    system_prompt=(
                        f"You are an IELTS Writing examiner scoring ONLY the '{criterion}' "
                        "criterion. Cite exact substrings from the essay with character "
                        "start_offset and end_offset, category, severity, and write "
                        "explanations in Vietnamese. Do NOT compute overall totals."
                    ),
                    user_prompt=criterion_user_prompt,
                    schema=CriterionScore,
                    thinking_budget=self.thinking_budget,
                )
                assert isinstance(result, CriterionScore)
                return result

            revision_user_prompt = (
                f"TASK_NUMBER: {task_number}\n"
                f"PROMPT:\n<<<PROMPT>>>\n{prompt}\n<<<END_PROMPT>>>\n"
                f"ESSAY:\n<<<ESSAY>>>\n{essay}\n<<<END_ESSAY>>>\n"
            )

            criterion_tasks = [_score_criterion(c) for c in CRITERIA_ORDER]
            revision_task = invoke_llm_json(
                self.provider,
                system_prompt=(
                    "You are an IELTS Writing tutor. Produce a minimal_revision "
                    "(minimal correction fixing errors while keeping the student's ideas) "
                    "and an upgraded_revision (Band 7.5-8.0 academic upgrade)."
                ),
                user_prompt=revision_user_prompt,
                schema=_RevisionBundle,
                thinking_budget=self.thinking_budget,
            )

            results = await asyncio.gather(*criterion_tasks, revision_task)
            raw_criteria = list(results[:4])  # type: ignore[arg-type]
            revisions = results[4]  # type: ignore[assignment]

        # Stage 3: Anti-hallucination & Consistency Checker
        consistency_warnings: list[str] = []
        total_dropped = 0
        total_repaired = 0
        verified_criteria: list[CriterionScore] = []

        if sorted(c.criterion for c in raw_criteria) != sorted(CRITERIA_ORDER):
            raise ValueError("Expected one result per criterion")
        if prompt_requirements.task_number != task_number:
            raise ValueError("Task mismatch")
        prompt_requirements.min_words = min_words
        checks = prompt_requirements.checks
        if len(checks) != len(prompt_requirements.required_elements):
            prompt_requirements.checks = []
        for check in prompt_requirements.checks:
            if check.status == "missing":
                check.quote = ""
            elif not check.quote.strip() or check.quote not in essay:
                check.status, check.quote = "unverified", ""
                total_dropped += 1
        if self.lazy and not isinstance(self.provider, MockLLMProvider):
            if not prompt_requirements.checks or any(not c.dimensions for c in raw_criteria):
                consistency_warnings.append("Chưa đủ dẫn chứng cho một số tiêu chí hoặc yêu cầu đề.")
        raw_criteria.sort(key=lambda c: CRITERIA_ORDER.index(c.criterion))
        for score in raw_criteria:
            valid = [d for d in score.dimensions if d.quote.strip() and d.quote in essay]
            total_dropped += len(score.dimensions) - len(valid)
            score.dimensions = valid
            for issue in score.issues:
                issue.criterion = score.criterion
            verified_issues, dropped, repaired = _verify_and_repair_issues(essay, score.issues)
            total_dropped += dropped
            total_repaired += repaired
            normalized_band = round_ielts_band(score.band)
            verified_criteria.append(
                score.model_copy(
                    update={
                        "band": normalized_band,
                        "issues": verified_issues,
                    }
                )
            )

        if total_dropped > 0:
            consistency_warnings.append(
                f"Dropped {total_dropped} hallucinated issue(s) not present in the submitted essay."
            )

        # Word count penalty & severe Task Achievement cap
        if word_count < min_words:
            consistency_warnings.append(
                f"Task {task_number} is under the minimum word count ({word_count}/{min_words} words)."
            )
            if word_count < int(min_words * 0.6):
                cap = 4.0 if word_count < int(min_words * 0.3) else 5.0
                for idx, item in enumerate(verified_criteria):
                    if item.criterion == "task_achievement" and item.band > cap:
                        verified_criteria[idx] = item.model_copy(update={"band": cap})
                        consistency_warnings.append(
                            f"Severe under-length penalty: Task Achievement capped at Band {cap:.1f}."
                        )

        # Inter-criterion score spread check
        bands = [c.band for c in verified_criteria]
        spread = (max(bands) - min(bands)) if bands else 0.0
        if spread > 2.5:
            consistency_warnings.append(
                f"High score spread detected across criteria ({spread:.1f} bands)."
            )

        # Strict Python task band calculation
        task_band = calculate_task_band(bands)

        if visual_status == "review":
            consistency_warnings.append("Cần đối chiếu lại hình và các nhận xét chưa xác minh.")
        elif visual_status == "unavailable":
            consistency_warnings.append("Chưa kiểm tra được hình. Điểm tạm tính chỉ dựa trên văn bản.")
        task_result = TaskScoringResult(
            visual_checks=visual_checks, visual_status=visual_status,
            question=prompt,
            task_number=task_number,
            word_count=word_count,
            prompt_requirements=prompt_requirements,
            criteria=verified_criteria,
            task_band=task_band,
            minimal_revision=revisions.minimal_revision,
            upgraded_revision=revisions.upgraded_revision,
            consistency_warnings=consistency_warnings,
            dropped_hallucinated_issues=total_dropped,
        )

        task_evidence = {
            "figure_count": len(figures), "visual_status": visual_status,
            "skill_version": version if self.provider.provider_name != "mock" else "simulation",
            "word_count": word_count,
            "min_words": min_words,
            "criteria_bands": {c.criterion: c.band for c in verified_criteria},
            "score_spread": round(spread, 2),
            "dropped_hallucinated_issues": total_dropped,
            "repaired_issue_offsets": total_repaired,
            "warnings": consistency_warnings,
        }
        return task_result, task_evidence

    async def score_submission(
        self,
        task1_prompt: str | None = None,
        task1_essay: str | None = None,
        task2_prompt: str | None = None,
        task2_essay: str | None = None,
    ) -> WritingScoringOutput:
        """Run the full 3-stage scoring pipeline on Task 1 and/or Task 2."""
        has_t1 = bool(task1_essay and task1_essay.strip())
        has_t2 = bool(task2_essay and task2_essay.strip())
        if not has_t1 and not has_t2:
            raise ValueError("At least one non-empty essay (task1_essay or task2_essay) must be provided.")

        start_time = time.perf_counter()

        task1_result: TaskScoringResult | None = None
        task2_result: TaskScoringResult | None = None
        evidence: dict[str, Any] = {}

        if has_t1 and has_t2:
            (task1_result, ev1), (task2_result, ev2) = await asyncio.gather(
                self._score_single_task(1, task1_prompt or "IELTS Writing Task 1", task1_essay or ""),
                self._score_single_task(2, task2_prompt or "IELTS Writing Task 2", task2_essay or ""),
            )
            evidence["task1"] = ev1
            evidence["task2"] = ev2
        elif has_t1:
            task1_result, ev1 = await self._score_single_task(
                1, task1_prompt or "IELTS Writing Task 1", task1_essay or ""
            )
            evidence["task1"] = ev1
        else:
            task2_result, ev2 = await self._score_single_task(
                2, task2_prompt or "IELTS Writing Task 2", task2_essay or ""
            )
            evidence["task2"] = ev2

        overall_band = calculate_writing_overall_band(
            task1_result.task_band if task1_result else None,
            task2_result.task_band if task2_result else None,
        )

        # Deterministic confidence calculation based on consistency signals
        confidence = 0.90
        for key in ("task1", "task2"):
            ev = evidence.get(key)
            if not ev:
                continue
            if ev["score_spread"] > 2.5:
                confidence -= 0.35
            if ev["dropped_hallucinated_issues"] > 0:
                confidence -= min(0.30, 0.10 * ev["dropped_hallucinated_issues"])
            if ev["word_count"] < int(ev["min_words"] * 0.5):
                confidence -= 0.10

        confidence = round(max(0.0, min(1.0, confidence)), 2)
        needs_manual_review = confidence < 0.6 or any(
            any(w.startswith("Chưa đủ dẫn chứng") for w in ev.get("warnings", []))
            for ev in evidence.values()
        )

        elapsed_ms = max(1, int((time.perf_counter() - start_time) * 1000))
        usage = self.provider.get_usage_stats()
        if task1_result and task1_result.visual_status in ("review", "unavailable"):
            needs_manual_review = True
        if self.vision and self.figures and has_t1:
            vu = self.vision.get_usage_stats()
            evidence["task1"]["vision_usage"] = vu.model_dump()
            evidence["task1"]["vision_model"] = self.vision.model_version
            if not usage.call_count and task1_result.visual_status != "unavailable":
                usage = vu
            elif self.vision is not self.provider:
                for key in ("prompt_token_count", "cached_token_count", "candidates_token_count",
                            "thoughts_token_count", "total_token_count", "call_count", "total_latency_ms"):
                    setattr(usage, key, getattr(usage,key) + getattr(vu,key))
        evidence["token_usage"] = usage.model_dump()
        evidence["cache_share"] = round(usage.cached_token_count / usage.prompt_token_count, 4) if usage.prompt_token_count else None
        evidence["simulation"] = isinstance(self.provider, MockLLMProvider)
        evidence["actual_provider"] = usage.actual_provider or getattr(self.provider, "provider_name", "mock")
        evidence["fallback_used"] = usage.fallback_used

        return WritingScoringOutput(
            task1=task1_result,
            task2=task2_result,
            overall_band=overall_band,
            is_official=False,
            score_label="AI Estimated Band Score",
            confidence=confidence,
            needs_manual_review=needs_manual_review,
            model_version=usage.actual_model_version or self.provider.model_version,
            prompt_version=self.prompt_version,
            rubric_version=self.rubric_version,
            processing_time_ms=elapsed_ms,
            evidence=evidence,
        )
