import io
import math
import struct
import wave

import pytest
from pydantic import BaseModel

from app.engines.audio_quality import AudioQualityAnalyzer
from app.engines.speaking_pipeline import (
    SpeakingAnswerInput,
    SpeakingCriterionScore,
    SpeakingEvidenceItem,
    SpeakingScoringPipeline,
    calculate_speaking_overall_band,
)
from app.engines.stt_provider import MockSTTProvider
from app.engines.writing_pipeline import LLMProvider, MockLLMProvider


def make_clean_speech_wav(duration_sec: float = 3.0, sample_rate: int = 16000) -> bytes:
    """Synthesize a clean 16-bit PCM WAV with speech-like sine bursts and low noise floor."""
    n_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_samples):
            t = i / sample_rate
            # 0.45s voiced speech burst + 0.15s quiet pause (repeating every 0.6s)
            phase = t % 0.6
            if phase < 0.45:
                # Modulated voice-like signal around 220Hz + 440Hz at ~0.35 amplitude (no clipping)
                val = 0.25 * math.sin(2.0 * math.pi * 220.0 * t) + 0.12 * math.sin(2.0 * math.pi * 440.0 * t)
            else:
                # Very low background noise floor (~0.002 amplitude)
                val = 0.002 * math.sin(2.0 * math.pi * 60.0 * t)
            sample = max(-32767, min(32767, int(val * 32767)))
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def make_silent_wav(duration_sec: float = 2.0, sample_rate: int = 16000) -> bytes:
    """Synthesize a completely silent PCM WAV."""
    n_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * n_samples)
    return buf.getvalue()


def make_clipped_wav(duration_sec: float = 2.0, sample_rate: int = 16000) -> bytes:
    """Synthesize a heavily clipped PCM WAV (amplitude pinned at +-1.0)."""
    n_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(n_samples):
            sample = 32767 if (i // 20) % 2 == 0 else -32767
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


class TestSpeakingBandMath:
    @pytest.mark.parametrize(
        "criteria_bands,expected",
        [
            ([6.0, 6.5, 6.0, 6.0], 6.0),  # 6.125 -> 6.0
            ([6.5, 6.5, 6.0, 6.0], 6.5),  # 6.25 -> 6.5
            ([7.0, 6.5, 6.5, 6.5], 6.5),  # 6.625 -> 6.5
            ([7.0, 7.0, 6.5, 6.5], 7.0),  # 6.75 -> 7.0
            ([7.0, 7.0, 7.0, 7.0], 7.0),
            ([8.0, 7.5, 7.5, 8.0], 8.0),  # 7.75 -> 8.0
        ],
    )
    def test_calculate_speaking_overall_band(self, criteria_bands, expected):
        assert calculate_speaking_overall_band(criteria_bands) == expected


class TestAudioQualityAnalyzer:
    def test_clean_speech_wav_is_acceptable(self):
        analyzer = AudioQualityAnalyzer()
        metrics = analyzer.analyze(make_clean_speech_wav(3.0), mime_type="audio/wav")
        assert metrics.duration_sec == pytest.approx(3.0, abs=0.1)
        assert metrics.sample_rate == 16000
        assert metrics.clipping_ratio == pytest.approx(0.0, abs=0.01)
        assert metrics.speech_ratio >= 0.12
        assert metrics.snr_db >= 6.0
        assert metrics.is_acceptable is True
        assert metrics.insufficient_audio_quality is False

    def test_silent_wav_flagged_insufficient_audio_quality(self):
        analyzer = AudioQualityAnalyzer()
        metrics = analyzer.analyze(make_silent_wav(2.0), mime_type="audio/wav")
        assert metrics.is_acceptable is False
        assert metrics.insufficient_audio_quality is True

    def test_clipped_wav_flagged_insufficient_audio_quality(self):
        analyzer = AudioQualityAnalyzer()
        metrics = analyzer.analyze(make_clipped_wav(2.0), mime_type="audio/wav")
        assert metrics.clipping_ratio > 0.15
        assert metrics.is_acceptable is False
        assert metrics.insufficient_audio_quality is True


class HallucinatingSpeakingLLMProvider(LLMProvider):
    """Returns a SpeakingCriterionScore containing a fabricated evidence item not in the transcript."""

    model_version = "mock-speaking-hallucinator-v1"

    async def generate_json(
        self, system_prompt: str, user_prompt: str, schema: type[BaseModel]
    ) -> BaseModel:
        if schema is SpeakingCriterionScore:
            criterion = "fluency_coherence"
            for line in user_prompt.splitlines():
                if line.startswith("CRITERION:"):
                    criterion = line.split(":", 1)[1].strip()
                    break
            return SpeakingCriterionScore(
                criterion=criterion,
                band=6.5,
                status="scored",
                confidence=0.85,
                summary_vi="Đánh giá thử nghiệm.",
                strengths=["Trả lời đúng trọng tâm."],
                weaknesses=["Cần mở rộng từ vựng."],
                evidence=[
                    SpeakingEvidenceItem(
                        answer_id="ans-1",
                        text="FABRICATED_UNSPOKEN_SENTENCE_THAT_NEVER_EXISTED_XYZ",
                        start_ms=0,
                        end_ms=500,
                        label="improvement",
                        criterion=criterion,
                        explanation_vi="Hallucinated evidence that must be dropped by grounding check.",
                    )
                ],
            )
        raise ValueError(f"Unexpected schema {schema.__name__}")


class TestSpeakingPipelineGuardrails:
    @pytest.mark.asyncio
    async def test_clean_speaking_pipeline_end_to_end(self):
        pipeline = SpeakingScoringPipeline()
        answers = [
            SpeakingAnswerInput(
                answer_id="ans-1",
                question_id="q-1",
                part=1,
                prompt_text="What is your typical morning routine?",
                sample_answer="I usually wake up at 6:30 a.m. and go for a brisk walk.",
                audio_url="/api/v1/speaking/audio/test/ans-1.wav",
                audio_bytes=make_clean_speech_wav(3.0),
                mime_type="audio/wav",
            )
        ]

        output = await pipeline.run(answers)
        assert output.is_official is False
        assert output.score_label == "AI Estimated Band Score"
        assert output.insufficient_audio_quality is False
        assert len(output.criteria) == 4
        assert len(output.question_feedbacks) == 1
        assert output.overall_band is not None
        assert output.overall_band == calculate_speaking_overall_band([c.band for c in output.criteria if c.band is not None])
        assert output.model_version
        assert output.prompt_version
        assert output.rubric_version
        assert output.processing_time_ms >= 0

    @pytest.mark.asyncio
    async def test_guardrail_1_poor_audio_disables_pronunciation_and_flags_review(self):
        pipeline = SpeakingScoringPipeline()
        answers = [
            SpeakingAnswerInput(
                answer_id="ans-bad",
                question_id="q-1",
                part=1,
                prompt_text="Describe a piece of technology you use daily.",
                audio_bytes=make_silent_wav(2.0),
                mime_type="audio/wav",
            )
        ]

        output = await pipeline.run(answers)
        pron = next(c for c in output.criteria if c.criterion == "pronunciation")
        assert pron.status == "insufficient_audio_quality"
        assert pron.band is None
        assert output.insufficient_audio_quality is True
        assert output.requires_human_review is True
        assert "insufficient_audio_quality" in output.guardrails_triggered

    @pytest.mark.asyncio
    async def test_guardrail_2_low_asr_confidence_reduces_lr_and_gra_confidence(self):
        clean_wav = make_clean_speech_wav(3.0)
        answers = [
            SpeakingAnswerInput(
                answer_id="ans-asr",
                question_id="q-1",
                part=1,
                prompt_text="How often do you use your smartphone?",
                audio_bytes=clean_wav,
                mime_type="audio/wav",
            )
        ]

        baseline_pipeline = SpeakingScoringPipeline(
            stt_provider=MockSTTProvider(forced_confidence=0.92),
            asr_confidence_threshold=0.75,
        )
        low_asr_pipeline = SpeakingScoringPipeline(
            stt_provider=MockSTTProvider(forced_confidence=0.55),
            asr_confidence_threshold=0.75,
        )

        baseline = await baseline_pipeline.run(answers)
        low_asr = await low_asr_pipeline.run(answers)

        assert low_asr.avg_asr_confidence < 0.75
        assert "low_asr_confidence" in low_asr.guardrails_triggered

        base_lr = next(c for c in baseline.criteria if c.criterion == "lexical_resource")
        low_lr = next(c for c in low_asr.criteria if c.criterion == "lexical_resource")
        base_gra = next(c for c in baseline.criteria if c.criterion == "grammatical_range_accuracy")
        low_gra = next(c for c in low_asr.criteria if c.criterion == "grammatical_range_accuracy")

        assert low_lr.confidence < base_lr.confidence
        assert low_gra.confidence < base_gra.confidence

    @pytest.mark.asyncio
    async def test_guardrail_3_hallucinated_evidence_is_dropped(self):
        pipeline = SpeakingScoringPipeline(llm_provider=HallucinatingSpeakingLLMProvider())
        answers = [
            SpeakingAnswerInput(
                answer_id="ans-1",
                question_id="q-1",
                part=1,
                prompt_text="What do you enjoy doing in your free time?",
                audio_bytes=make_clean_speech_wav(3.0),
                mime_type="audio/wav",
            )
        ]

        output = await pipeline.run(answers)
        assert output.dropped_hallucinated_evidence >= 1
        for crit in output.criteria:
            for item in crit.evidence:
                assert item.text != "FABRICATED_UNSPOKEN_SENTENCE_THAT_NEVER_EXISTED_XYZ"
        for qf in output.question_feedbacks:
            for item in qf.strengths + qf.improvements:
                assert item.text != "FABRICATED_UNSPOKEN_SENTENCE_THAT_NEVER_EXISTED_XYZ"
