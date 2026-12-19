"""Multi-stage & Guardrailed IELTS Speaking Scoring Pipeline.

Orchestrates:
    1. AudioQualityAnalyzer (PCM waveform / blob checks)
    2. STTProvider (word-level timestamps & ASR confidence)
    3. compute_fluency_metrics (pure Python temporal fluency metrics)
    4. PronunciationProvider (word-level pronunciation assessment)
    5. Independent 4-criteria IELTS Speaking rubric evaluation via LLMProvider
    6. Mandatory Python Guardrails:
       - Strict Python overall band calculation (`calculate_speaking_overall_band`).
       - Low ASR confidence (< threshold): reduces Lexical & Grammar confidence
         and records `"low_asr_confidence"`.
       - Insufficient audio quality: Pronunciation status set to
         `"insufficient_audio_quality"`, `band=None`, `requires_human_review=True`,
         and records `"insufficient_audio_quality"`.
       - Evidence grounding check: drops any `SpeakingEvidenceItem` whose `text`
         does not appear in the actual transcript and increments
         `dropped_hallucinated_evidence`.
"""

from __future__ import annotations

import asyncio
import re
import time
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, Field

from .audio_quality import AudioQualityAnalyzer, AudioQualityMetrics
from .fluency_metrics import FluencyMetrics, compute_fluency_metrics
from .llm_base import MediaPart, invoke_llm_json
from .pronunciation_provider import (
    MockPronunciationProvider,
    PronunciationIssue,
    PronunciationProvider,
    PronunciationResult,
)
from .stt_provider import MockSTTProvider, STTProvider, STTResult, WordTimestamp
from .writing_pipeline import LLMProvider, MockLLMProvider, round_ielts_band

SpeakingCriterionName = Literal[
    "fluency_coherence",
    "lexical_resource",
    "grammatical_range_accuracy",
    "pronunciation",
]

SPEAKING_CRITERIA_ORDER: tuple[SpeakingCriterionName, ...] = (
    "fluency_coherence",
    "lexical_resource",
    "grammatical_range_accuracy",
    "pronunciation",
)


# ---------------------------------------------------------------------------
# Pydantic v2 Schemas (Phase 2 Contract Section 2.5)
# ---------------------------------------------------------------------------

class SpeakingAnswerInput(BaseModel):
    answer_id: str
    question_id: str
    part: Literal[1, 2, 3]
    prompt_text: str
    sample_answer: str = ""
    audio_url: str = ""
    audio_bytes: bytes
    mime_type: str = "audio/wav"


class SpeakingEvidenceItem(BaseModel):
    answer_id: str
    text: str
    start_ms: int
    end_ms: int
    label: Literal["strength", "improvement"]
    criterion: SpeakingCriterionName
    explanation_vi: str


class SpeakingCriterionScore(BaseModel):
    criterion: SpeakingCriterionName
    band: float | None
    status: Literal["scored", "insufficient_audio_quality"] = "scored"
    confidence: float
    summary_vi: str
    strengths: list[str]
    weaknesses: list[str]
    evidence: list[SpeakingEvidenceItem] = Field(default_factory=list)


class SpeakingQuestionFeedback(BaseModel):
    answer_id: str
    question_id: str
    part: Literal[1, 2, 3]
    prompt_text: str
    audio_url: str
    raw_transcript: str
    punctuated_transcript: str
    words: list[WordTimestamp] = Field(default_factory=list)
    audio_quality: AudioQualityMetrics
    fluency_metrics: FluencyMetrics
    pronunciation_issues: list[PronunciationIssue] = Field(default_factory=list)
    strengths: list[SpeakingEvidenceItem] = Field(default_factory=list)
    improvements: list[SpeakingEvidenceItem] = Field(default_factory=list)
    upgraded_answer: str
    sample_answer: str


class SpeakingScoringOutput(BaseModel):
    overall_band: float | None
    criteria: list[SpeakingCriterionScore]
    question_feedbacks: list[SpeakingQuestionFeedback]
    is_official: bool = False
    score_label: str = "AI Estimated Band Score"
    confidence: float
    requires_human_review: bool = False
    insufficient_audio_quality: bool = False
    avg_asr_confidence: float
    guardrails_triggered: list[str] = Field(default_factory=list)
    dropped_hallucinated_evidence: int = 0
    model_version: str
    prompt_version: str
    rubric_version: str
    processing_time_ms: int
    evidence: dict[str, Any] = Field(default_factory=dict)


class _BatchedSpeakingRubric(BaseModel):
    """Single-request 4-criteria Speaking rubric schema (for Groq Free Tier 8,000 TPM)."""

    criteria: list[SpeakingCriterionScore]


# ---------------------------------------------------------------------------
# Pure Python Band Math
# ---------------------------------------------------------------------------

def calculate_speaking_overall_band(criteria_bands: list[float]) -> float:
    """Compute IELTS Speaking overall band (equal 25% weight average rounded to 0.5)."""
    if not criteria_bands:
        return 0.0
    total = sum((Decimal(str(b)) for b in criteria_bands), Decimal("0"))
    avg = total / Decimal(len(criteria_bands))
    return round_ielts_band(float(avg))


# ---------------------------------------------------------------------------
# Grounding & Helper Utilities
# ---------------------------------------------------------------------------

def _normalize_for_grounding(text: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9'\s]+", " ", text or "")
    return re.sub(r"\s+", " ", cleaned).strip().lower()


def _is_evidence_grounded(
    item: SpeakingEvidenceItem,
    transcripts_by_answer: dict[str, tuple[str, str]],
) -> bool:
    needle = _normalize_for_grounding(item.text)
    if not needle:
        return False

    pair = transcripts_by_answer.get(item.answer_id)
    if pair is not None:
        raw_norm, punc_norm = pair
        return needle in raw_norm or needle in punc_norm

    # Fallback: check across all answers if answer_id was omitted or mismatched
    for raw_norm, punc_norm in transcripts_by_answer.values():
        if needle in raw_norm or needle in punc_norm:
            return True
    return False


def _slice_phrase(words: list[WordTimestamp], start_idx: int, length: int = 4) -> tuple[str, int, int]:
    if not words:
        return ("", 0, 0)
    s = max(0, min(start_idx, len(words) - 1))
    e = min(len(words), s + max(1, length))
    chunk = words[s:e]
    return (" ".join(w.word for w in chunk), chunk[0].start_ms, chunk[-1].end_ms)


def _build_upgraded_answer(punctuated_transcript: str) -> str:
    cleaned = re.sub(
        r"\b(um|uh|er|ah|like|basically),?\s*",
        "",
        punctuated_transcript,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return ""
    if cleaned[0].islower():
        cleaned = cleaned[0].upper() + cleaned[1:]
    return f"To elaborate further, {cleaned[0].lower() + cleaned[1:]}" if len(cleaned) > 1 else cleaned


# ---------------------------------------------------------------------------
# Speaking Scoring Pipeline
# ---------------------------------------------------------------------------

class SpeakingScoringPipeline:
    """End-to-end Speaking evaluation pipeline with mandatory Python guardrails."""

    def __init__(
        self,
        llm_provider: LLMProvider | None = None,
        stt_provider: STTProvider | None = None,
        pronunciation_provider: PronunciationProvider | None = None,
        audio_analyzer: AudioQualityAnalyzer | None = None,
        asr_confidence_threshold: float = 0.75,
        rubric_version: str = "ielts-speaking-v1",
        prompt_version: str = "speaking-prompt-v1",
        thinking_budget: int | None = 2048,
    ) -> None:
        self.llm_provider: LLMProvider = llm_provider or MockLLMProvider()
        self.stt_provider: STTProvider = stt_provider or MockSTTProvider()
        self.pronunciation_provider: PronunciationProvider = (
            pronunciation_provider or MockPronunciationProvider()
        )
        self.audio_analyzer: AudioQualityAnalyzer = audio_analyzer or AudioQualityAnalyzer()
        self.asr_confidence_threshold = asr_confidence_threshold
        self.rubric_version = rubric_version
        self.prompt_version = prompt_version
        self.thinking_budget = thinking_budget

    async def run(self, answers: list[SpeakingAnswerInput]) -> SpeakingScoringOutput:
        """Analyze audio, transcribe, compute fluency/pronunciation, score 4 criteria, and enforce guardrails."""
        if not answers:
            raise ValueError("At least one SpeakingAnswerInput must be provided.")

        start_time = time.perf_counter()

        # Stage 1-4: Per-answer audio quality -> STT -> fluency -> pronunciation
        analyzed_records: list[dict[str, Any]] = []
        for ans in answers:
            aq = self.audio_analyzer.analyze(ans.audio_bytes, ans.mime_type)
            stt = await self.stt_provider.transcribe(
                ans.audio_bytes,
                mime_type=ans.mime_type,
                prompt_hint=ans.prompt_text,
            )
            fluency = compute_fluency_metrics(stt.words, total_duration_ms=stt.duration_ms)
            pron = await self.pronunciation_provider.assess(
                ans.audio_bytes,
                stt_result=stt,
                mime_type=ans.mime_type,
            )
            analyzed_records.append(
                {
                    "input": ans,
                    "audio_quality": aq,
                    "stt": stt,
                    "fluency": fluency,
                    "pronunciation": pron,
                }
            )

        avg_asr_confidence = round(
            sum(r["stt"].avg_confidence for r in analyzed_records) / len(analyzed_records),
            3,
        )
        insufficient_audio = any(r["audio_quality"].insufficient_audio_quality for r in analyzed_records)

        # Stage 5: Independent 4-criteria rubric scoring
        if type(self.llm_provider) is MockLLMProvider:
            raw_criteria = [
                self._mock_score_criterion(criterion, analyzed_records)
                for criterion in SPEAKING_CRITERIA_ORDER
            ]
        elif getattr(self.llm_provider, "prefer_batched_rubric", False):
            # 2-step text+metrics batched scoring (Groq Free Tier 8,000 TPM optimization)
            raw_criteria = await self._llm_score_batched_criteria(analyzed_records)
        else:
            raw_criteria = list(
                await asyncio.gather(
                    *(
                        self._llm_score_criterion(criterion, analyzed_records)
                        for criterion in SPEAKING_CRITERIA_ORDER
                    )
                )
            )

        # Stage 6: Mandatory Python Guardrails
        guardrails_triggered: list[str] = []
        dropped_hallucinated_evidence = 0
        requires_human_review = False

        transcripts_by_answer: dict[str, tuple[str, str]] = {
            r["input"].answer_id: (
                _normalize_for_grounding(r["stt"].raw_transcript),
                _normalize_for_grounding(r["stt"].punctuated_transcript),
            )
            for r in analyzed_records
        }

        verified_criteria: list[SpeakingCriterionScore] = []
        for score in raw_criteria:
            # Guardrail 4: Evidence grounding check in Python
            grounded_evidence: list[SpeakingEvidenceItem] = []
            for item in score.evidence:
                if _is_evidence_grounded(item, transcripts_by_answer):
                    grounded_evidence.append(item)
                else:
                    dropped_hallucinated_evidence += 1

            updated_band = round_ielts_band(score.band) if score.band is not None else None
            updated_conf = round(max(0.0, min(1.0, score.confidence)), 3)
            updated_status = score.status

            # Guardrail 2: Low ASR confidence -> lower lexical & grammar confidence
            if avg_asr_confidence < self.asr_confidence_threshold and score.criterion in (
                "lexical_resource",
                "grammatical_range_accuracy",
            ):
                updated_conf = round(min(updated_conf, max(0.2, avg_asr_confidence * 0.75)), 3)

            # Guardrail 3: Insufficient audio quality -> Pronunciation unscoreable + human review
            if insufficient_audio and score.criterion == "pronunciation":
                updated_status = "insufficient_audio_quality"
                updated_band = None
                updated_conf = round(min(updated_conf, 0.2), 3)

            verified_criteria.append(
                score.model_copy(
                    update={
                        "band": updated_band,
                        "status": updated_status,
                        "confidence": updated_conf,
                        "evidence": grounded_evidence,
                    }
                )
            )

        if avg_asr_confidence < self.asr_confidence_threshold:
            guardrails_triggered.append("low_asr_confidence")
            if avg_asr_confidence < 0.6:
                requires_human_review = True

        if insufficient_audio:
            guardrails_triggered.append("insufficient_audio_quality")
            requires_human_review = True

        if dropped_hallucinated_evidence > 0:
            guardrails_triggered.append("dropped_hallucinated_evidence")

        # Guardrail 1: Overall band computed strictly in Python
        scored_bands = [c.band for c in verified_criteria if c.band is not None]
        overall_band: float | None = (
            calculate_speaking_overall_band(scored_bands) if scored_bands else None
        )

        # Aggregate overall confidence
        overall_confidence = round(
            sum(c.confidence for c in verified_criteria) / len(verified_criteria),
            2,
        )
        if overall_confidence < 0.6:
            requires_human_review = True

        # Build per-question feedback bundles
        evidence_by_answer: dict[str, list[SpeakingEvidenceItem]] = {
            r["input"].answer_id: [] for r in analyzed_records
        }
        for crit in verified_criteria:
            for ev in crit.evidence:
                if ev.answer_id in evidence_by_answer:
                    evidence_by_answer[ev.answer_id].append(ev)

        question_feedbacks: list[SpeakingQuestionFeedback] = []
        for rec in analyzed_records:
            ans: SpeakingAnswerInput = rec["input"]
            stt: STTResult = rec["stt"]
            aq: AudioQualityMetrics = rec["audio_quality"]
            fluency: FluencyMetrics = rec["fluency"]
            pron: PronunciationResult = rec["pronunciation"]

            ans_evs = evidence_by_answer.get(ans.answer_id, [])
            strengths_evs = [e for e in ans_evs if e.label == "strength"]
            improvement_evs = [e for e in ans_evs if e.label == "improvement"]

            question_feedbacks.append(
                SpeakingQuestionFeedback(
                    answer_id=ans.answer_id,
                    question_id=ans.question_id,
                    part=ans.part,
                    prompt_text=ans.prompt_text,
                    audio_url=ans.audio_url,
                    raw_transcript=stt.raw_transcript,
                    punctuated_transcript=stt.punctuated_transcript,
                    words=stt.words,
                    audio_quality=aq,
                    fluency_metrics=fluency,
                    pronunciation_issues=pron.issues,
                    strengths=strengths_evs,
                    improvements=improvement_evs,
                    upgraded_answer=_build_upgraded_answer(stt.punctuated_transcript),
                    sample_answer=ans.sample_answer,
                )
            )

        elapsed_ms = max(1, int((time.perf_counter() - start_time) * 1000))
        usage = self.llm_provider.get_usage_stats()

        return SpeakingScoringOutput(
            overall_band=overall_band,
            criteria=verified_criteria,
            question_feedbacks=question_feedbacks,
            is_official=False,
            score_label="AI Estimated Band Score",
            confidence=overall_confidence,
            requires_human_review=requires_human_review,
            insufficient_audio_quality=insufficient_audio,
            avg_asr_confidence=avg_asr_confidence,
            guardrails_triggered=guardrails_triggered,
            dropped_hallucinated_evidence=dropped_hallucinated_evidence,
            model_version=usage.actual_model_version or self.llm_provider.model_version,
            prompt_version=self.prompt_version,
            rubric_version=self.rubric_version,
            processing_time_ms=elapsed_ms,
            evidence={
                "simulation": self.stt_provider.provider_version.startswith("mock") or getattr(self.llm_provider,"provider_name","")=="mock",
                "stt_provider": self.stt_provider.provider_version,
                "pronunciation_provider": self.pronunciation_provider.provider_version,
                "answer_count": len(analyzed_records),
                "criteria_bands": {c.criterion: c.band for c in verified_criteria},
                "guardrails_triggered": guardrails_triggered,
                "dropped_hallucinated_evidence": dropped_hallucinated_evidence,
                "actual_provider": usage.actual_provider or getattr(self.llm_provider, "provider_name", "mock"),
                "fallback_used": usage.fallback_used,
                "token_usage": usage.model_dump(),
            },
        )

    async def _llm_score_batched_criteria(
        self,
        records: list[dict[str, Any]],
    ) -> list[SpeakingCriterionScore]:
        """Score all 4 Speaking criteria in 1 text+metrics request (Groq 2-step flow)."""
        blocks: list[str] = []
        for rec in records:
            ans: SpeakingAnswerInput = rec["input"]
            stt: STTResult = rec["stt"]
            fluency: FluencyMetrics = rec["fluency"]
            pron: PronunciationResult = rec["pronunciation"]
            words_preview = " ".join(
                f"{w.word}[{w.start_ms}-{w.end_ms}]" for w in stt.words[:80]
            )
            blocks.append(
                f"ANSWER_ID: {ans.answer_id} (Part {ans.part})\n"
                f"PROMPT: {ans.prompt_text}\n"
                f"TRANSCRIPT: {stt.punctuated_transcript}\n"
                f"WORD_TIMESTAMPS: {words_preview}\n"
                f"FLUENCY: wpm={fluency.speech_rate_wpm}, articulation_wpm={fluency.articulation_rate_wpm}, "
                f"phonation_ratio={fluency.phonation_ratio}, pauses>0.5s={fluency.pauses_over_0_5s}, "
                f"pauses>1s={fluency.pauses_over_1_0s}, pauses>2s={fluency.pauses_over_2_0s}, "
                f"mlr={fluency.mean_length_of_run}, fillers={fluency.filler_word_count}\n"
                f"PRONUNCIATION_ACCURACY: {pron.overall_accuracy_score}\n"
            )
        user_prompt = "\n---\n".join(blocks)
        batched = await invoke_llm_json(
            self.llm_provider,
            system_prompt=(
                "You are an IELTS Speaking examiner. In ONE structured JSON response, score ALL 4 "
                "criteria (fluency_coherence, lexical_resource, grammatical_range_accuracy, pronunciation) "
                "based strictly on the transcript and computed fluency/pronunciation metrics. "
                "Every evidence item MUST quote exact text from the transcript with answer_id, start_ms, "
                "end_ms, label ('strength' or 'improvement'), and explanation_vi in Vietnamese. "
                "Do NOT compute overall band totals."
            ),
            user_prompt=user_prompt,
            schema=_BatchedSpeakingRubric,
            thinking_budget=self.thinking_budget,
            media_parts=None,  # Strictly 2-step flow: STT -> Python Fluency -> Text Rubric LLM
        )
        assert isinstance(batched, _BatchedSpeakingRubric)
        return list(batched.criteria)

    async def _llm_score_criterion(
        self,
        criterion: SpeakingCriterionName,
        records: list[dict[str, Any]],
    ) -> SpeakingCriterionScore:
        blocks: list[str] = []
        media_parts: list[MediaPart] = []
        for rec in records:
            ans: SpeakingAnswerInput = rec["input"]
            stt: STTResult = rec["stt"]
            fluency: FluencyMetrics = rec["fluency"]
            words_preview = " ".join(
                f"{w.word}[{w.start_ms}-{w.end_ms}]" for w in stt.words[:80]
            )
            blocks.append(
                f"ANSWER_ID: {ans.answer_id} (Part {ans.part})\n"
                f"PROMPT: {ans.prompt_text}\n"
                f"TRANSCRIPT: {stt.punctuated_transcript}\n"
                f"WORD_TIMESTAMPS: {words_preview}\n"
                f"FLUENCY: wpm={fluency.speech_rate_wpm}, articulation_wpm={fluency.articulation_rate_wpm}, "
                f"pauses>0.5s={fluency.pauses_over_0_5s}, pauses>1s={fluency.pauses_over_1_0s}, "
                f"pauses>2s={fluency.pauses_over_2_0s}, fillers={fluency.filler_word_count}\n"
            )
            if ans.audio_bytes:
                media_parts.append(
                    MediaPart(
                        data=ans.audio_bytes,
                        mime_type=ans.mime_type or "audio/wav",
                        label=f"Part {ans.part} answer_id={ans.answer_id}",
                    )
                )
        user_prompt = (
            f"CRITERION: {criterion}\n\n"
            + "\n---\n".join(blocks)
        )
        result = await invoke_llm_json(
            self.llm_provider,
            system_prompt=(
                f"You are an IELTS Speaking examiner scoring ONLY '{criterion}'. "
                "Use both the attached candidate audio recordings and the transcript/fluency metrics. "
                "Every evidence item MUST quote exact text from the transcript with "
                "its answer_id, start_ms, end_ms, label ('strength' or 'improvement'), and "
                "explanation_vi in Vietnamese. Do NOT compute overall band totals."
            ),
            user_prompt=user_prompt,
            schema=SpeakingCriterionScore,
            thinking_budget=self.thinking_budget,
            media_parts=media_parts or None,
        )
        assert isinstance(result, SpeakingCriterionScore)
        return result

    def _mock_score_criterion(
        self,
        criterion: SpeakingCriterionName,
        records: list[dict[str, Any]],
    ) -> SpeakingCriterionScore:
        first_rec = records[0]
        first_ans: SpeakingAnswerInput = first_rec["input"]
        first_stt: STTResult = first_rec["stt"]
        avg_wpm = sum(r["fluency"].speech_rate_wpm for r in records) / len(records)
        total_fillers = sum(r["fluency"].filler_word_count for r in records)
        avg_pron_acc = sum(r["pronunciation"].overall_accuracy_score for r in records) / len(records)

        evidence_items: list[SpeakingEvidenceItem] = []

        if criterion == "fluency_coherence":
            band = round_ielts_band(7.0 if (115 <= avg_wpm <= 175 and total_fillers <= 3) else 6.5)
            # Grounded strength + improvement from real transcript words
            for rec in records:
                ans = rec["input"]
                words = rec["stt"].words
                if words:
                    text, s_ms, e_ms = _slice_phrase(words, 0, min(5, len(words)))
                    evidence_items.append(
                        SpeakingEvidenceItem(
                            answer_id=ans.answer_id,
                            text=text,
                            start_ms=s_ms,
                            end_ms=e_ms,
                            label="strength",
                            criterion=criterion,
                            explanation_vi="Mở đầu câu trả lời tự nhiên và duy trì mạch nói ổn định.",
                        )
                    )
                    # Find a filler word if present
                    filler_wt = next(
                        (w for w in words if w.word.lower().strip(",.") in {"um", "uh", "like", "actually"}),
                        None,
                    )
                    if filler_wt:
                        evidence_items.append(
                            SpeakingEvidenceItem(
                                answer_id=ans.answer_id,
                                text=filler_wt.word,
                                start_ms=filler_wt.start_ms,
                                end_ms=filler_wt.end_ms,
                                label="improvement",
                                criterion=criterion,
                                explanation_vi=(
                                    f"Hạn chế lặp từ đệm '{filler_wt.word}'; thay bằng khoảng nghỉ ngắn tự nhiên hoặc từ nối."
                                ),
                            )
                        )
            return SpeakingCriterionScore(
                criterion=criterion,
                band=band,
                status="scored",
                confidence=0.88,
                summary_vi=(
                    f"Tốc độ nói trung bình đạt {avg_wpm:.0f} từ/phút, ý tưởng triển khai mạch lạc; "
                    "cần giảm bớt từ đệm và khoảng ngắt dài để tiến tới Band 7.5+."
                ),
                strengths=["Duy trì được độ dài câu trả lời tốt và có sử dụng từ nối tự nhiên."],
                weaknesses=["Vẫn còn một vài từ đệm (um/like) khi chuyển ý."],
                evidence=evidence_items,
            )

        if criterion == "lexical_resource":
            band = 6.5
            for rec in records:
                ans = rec["input"]
                words = rec["stt"].words
                if len(words) >= 6:
                    text, s_ms, e_ms = _slice_phrase(words, min(4, len(words) - 1), 4)
                    evidence_items.append(
                        SpeakingEvidenceItem(
                            answer_id=ans.answer_id,
                            text=text,
                            start_ms=s_ms,
                            end_ms=e_ms,
                            label="strength",
                            criterion=criterion,
                            explanation_vi="Sử dụng cụm từ diễn đạt đúng chủ đề và tự nhiên trong ngữ cảnh nói.",
                        )
                    )
            return SpeakingCriterionScore(
                criterion=criterion,
                band=band,
                status="scored",
                confidence=0.86,
                summary_vi="Vốn từ vựng đủ rộng để diễn đạt rõ các chủ đề quen thuộc và trừu tượng ở mức khá.",
                strengths=["Dùng từ đúng ngữ cảnh, có một số collocation học thuật phù hợp."],
                weaknesses=["Có thể bổ sung thêm thành ngữ tự nhiên (idiomatic expressions) cho Part 2 & 3."],
                evidence=evidence_items,
            )

        if criterion == "grammatical_range_accuracy":
            band = 6.5
            for rec in records:
                ans = rec["input"]
                words = rec["stt"].words
                if len(words) >= 8:
                    text, s_ms, e_ms = _slice_phrase(words, len(words) // 2, 4)
                    evidence_items.append(
                        SpeakingEvidenceItem(
                            answer_id=ans.answer_id,
                            text=text,
                            start_ms=s_ms,
                            end_ms=e_ms,
                            label="strength",
                            criterion=criterion,
                            explanation_vi="Kết hợp tốt câu phức để giải thích nguyên nhân và kết quả.",
                        )
                    )
            return SpeakingCriterionScore(
                criterion=criterion,
                band=band,
                status="scored",
                confidence=0.85,
                summary_vi="Kiểm soát tốt các cấu trúc câu đơn và câu phức cơ bản; ít lỗi gây cản trở hiểu nghĩa.",
                strengths=["Sử dụng linh hoạt thì hiện tại, quá khứ và mệnh đề phụ thuộc."],
                weaknesses=["Cần đa dạng hóa thêm câu điều kiện và mệnh đề quan hệ không xác định."],
                evidence=evidence_items,
            )

        # pronunciation
        pron_band = round_ielts_band(7.0 if avg_pron_acc >= 80.0 else (6.5 if avg_pron_acc >= 70.0 else 6.0))
        for rec in records:
            ans = rec["input"]
            for issue in rec["pronunciation"].issues[:2]:
                evidence_items.append(
                    SpeakingEvidenceItem(
                        answer_id=ans.answer_id,
                        text=issue.word,
                        start_ms=issue.start_ms,
                        end_ms=issue.end_ms,
                        label="improvement",
                        criterion=criterion,
                        explanation_vi=issue.suggestion_vi,
                    )
                )
        if not evidence_items and first_stt.words:
            text, s_ms, e_ms = _slice_phrase(first_stt.words, 0, 2)
            evidence_items.append(
                SpeakingEvidenceItem(
                    answer_id=first_ans.answer_id,
                    text=text,
                    start_ms=s_ms,
                    end_ms=e_ms,
                    label="strength",
                    criterion=criterion,
                    explanation_vi="Phát âm rõ ràng, dễ nghe với ngữ điệu tự nhiên.",
                )
            )

        return SpeakingCriterionScore(
            criterion=criterion,
            band=pron_band,
            status="scored",
            confidence=0.84,
            summary_vi="Phát âm nhìn chung dễ hiểu; chú ý cải thiện trọng âm từ đa âm tiết và phụ âm cuối.",
            strengths=["Ngữ điệu ổn định, người nghe dễ dàng nắm bắt ý chính."],
            weaknesses=["Một số từ học thuật dài cần nhấn trọng âm chính xác hơn."],
            evidence=evidence_items,
        )
