"""Pronunciation Assessment Provider abstraction and adapters for IELTS Speaking.

Includes:
- `MockPronunciationProvider`: deterministically selects real words from
  `stt_result.words` with their exact `start_ms`/`end_ms` timestamps, IPA, and
  Vietnamese pronunciation guidance.
- `AzurePronunciationProvider`: async Azure Speech Pronunciation Assessment
  REST adapter (`httpx`).
"""

from __future__ import annotations

import base64
import json
import re
from abc import ABC, abstractmethod
from typing import Literal

import httpx
from pydantic import BaseModel, Field

from .stt_provider import STTResult


class PronunciationIssue(BaseModel):
    word: str
    start_ms: int
    end_ms: int
    expected_ipa: str
    observed_issue: str
    severity: Literal["minor", "moderate", "major"]
    confidence: float
    suggestion_vi: str


class PronunciationResult(BaseModel):
    issues: list[PronunciationIssue] = Field(default_factory=list)
    overall_accuracy_score: float
    provider_version: str


class PronunciationProvider(ABC):
    provider_version: str

    @abstractmethod
    async def assess(
        self,
        audio_bytes: bytes,
        stt_result: STTResult,
        mime_type: str = "audio/wav",
    ) -> PronunciationResult:
        """Assess word-level pronunciation accuracy and return timestamped issues."""


# Curated IELTS-relevant pronunciation targets: (expected_ipa, observed_issue, severity, suggestion_vi)
_CURATED_PRONUNCIATION_TARGETS: dict[
    str, tuple[str, str, Literal["minor", "moderate", "major"], str]
] = {
    "technology": (
        "/tekˈnɒl.ə.dʒi/",
        "Primary stress shifted to first syllable; /dʒ/ softened",
        "moderate",
        "Nhấn trọng âm vào âm tiết thứ 2 (-NOL-) và phát âm rõ phụ âm cuối /dʒi/.",
    ),
    "schedule": (
        "/ˈʃed.juːl/",
        "Unclear initial cluster /ʃ/ or /sk/ and vowel length",
        "moderate",
        "Đọc rõ /ˈʃed.juːl/ (Anh-Anh) hoặc /ˈskedʒ.uːl/ (Anh-Mỹ), nhấn mạnh âm tiết đầu.",
    ),
    "environment": (
        "/ɪnˈvaɪ.rən.mənt/",
        "Dropped medial /r/ and final consonant cluster /nt/",
        "moderate",
        "Phát âm rõ âm /vaɪ/ ở âm tiết thứ 2 và không nuốt phụ âm cuối /nt/.",
    ),
    "development": (
        "/dɪˈvel.əp.mənt/",
        "Stress misplaced; final /t/ unreleased",
        "minor",
        "Nhấn trọng âm vào âm tiết thứ 2 (-VEL-) và bật nhẹ âm cuối /t/.",
    ),
    "especially": (
        "/ɪˈspeʃ.əl.i/",
        "Added extra /e/ before /s/ cluster",
        "moderate",
        "Tránh thêm âm /e/ trước cụm /sp/; nhấn trọng âm vào âm tiết thứ 2 (-SPE-).",
    ),
    "actually": (
        "/ˈæk.tʃu.ə.li/",
        "Flattened /tʃ/ consonant cluster",
        "minor",
        "Phát âm rõ âm /tʃ/ ở giữa từ và giữ nhịp tự nhiên 3-4 âm tiết.",
    ),
    "usually": (
        "/ˈjuː.ʒu.ə.li/",
        "Substituted /z/ or /s/ for voiced /ʒ/",
        "moderate",
        "Rung dây thanh khi phát âm /ʒ/ ở giữa từ, tránh đọc thành /s/.",
    ),
    "through": (
        "/θruː/",
        "Dental fricative /θ/ pronounced as /t/ or /s/",
        "moderate",
        "Đặt nhẹ đầu lưỡi giữa hai hàm răng để phát âm chuẩn /θ/ trước khi chuyển sang /ruː/.",
    ),
    "think": (
        "/θɪŋk/",
        "Dental fricative /θ/ pronounced closer to /t/",
        "minor",
        "Đặt đầu lưỡi giữa hai răng cho âm /θ/ và giữ rõ âm cuối /k/.",
    ),
    "world": (
        "/wɜːld/",
        "Omitted dark /l/ and final /d/ cluster",
        "moderate",
        "Uốn lưỡi cho âm /ɜːl/ rồi chạm nhẹ đầu lưỡi lên lợi để kết thúc bằng /d/.",
    ),
    "comfortable": (
        "/ˈkʌmf.tə.bəl/",
        "Pronounced with four stressed syllables instead of three",
        "minor",
        "Đọc gọn thành 3 âm tiết /ˈkʌmf.tə.bəl/, không nhấn vào âm tiết thứ 2.",
    ),
    "productive": (
        "/prəˈdʌk.tɪv/",
        "Final /v/ devoiced to /f/",
        "minor",
        "Nhấn trọng âm vào -DUC- và rung nhẹ âm cuối /v/.",
    ),
    "smartphone": (
        "/ˈsmɑːt.fəʊn/",
        "Reduced /t/ and diphthong /əʊ/",
        "minor",
        "Kéo dài nguyên âm đôi /əʊ/ ở âm tiết thứ hai để phát âm tự nhiên hơn.",
    ),
    "university": (
        "/ˌjuː.nɪˈvɜː.sə.ti/",
        "Primary stress misplaced on first syllable",
        "moderate",
        "Đặt trọng âm chính vào âm tiết thứ 3 (-VER-), không phải âm đầu.",
    ),
    "significant": (
        "/sɪɡˈnɪf.ɪ.kənt/",
        "Final /nt/ cluster dropped",
        "minor",
        "Nhấn mạnh âm tiết thứ 2 (-NIF-) và phát âm rõ đuôi /kənt/.",
    ),
    "significantly": (
        "/sɪɡˈnɪf.ɪ.kənt.li/",
        "Slurred medial /kənt/ cluster",
        "minor",
        "Giữ rõ trọng âm ở -NIF- và tách mạch lạc cụm /kənt.li/.",
    ),
    "interesting": (
        "/ˈɪn.trəs.tɪŋ/",
        "Pronounced with four even syllables",
        "minor",
        "Đọc gọn 3 âm tiết /ˈɪn.trəs.tɪŋ/ với trọng âm rõ ở âm tiết đầu.",
    ),
    "vocabulary": (
        "/vəˈkæb.jə.lər.i/",
        "Stress shifted from second syllable",
        "moderate",
        "Nhấn trọng âm chính vào âm tiết thứ 2 (-CAB-).",
    ),
    "repetition": (
        "/ˌrep.ɪˈtɪʃ.ən/",
        "Primary stress misplaced on first syllable",
        "minor",
        "Nhấn trọng âm chính vào âm tiết thứ 3 (-TI-) trước đuôi -tion.",
    ),
    "accessible": (
        "/əkˈses.ə.bəl/",
        "Initial vowel over-stressed",
        "minor",
        "Giảm nhẹ âm đầu /ək/ và nhấn mạnh vào âm tiết thứ 2 (-SES-).",
    ),
    "education": (
        "/ˌedʒ.uˈkeɪ.ʃən/",
        "Weak diphthong /eɪ/ before /ʃən/",
        "minor",
        "Nhấn trọng âm vào -CA- và phát âm rõ nguyên âm đôi /eɪ/.",
    ),
    "governments": (
        "/ˈɡʌv.ən.mənts/",
        "Final plural cluster /nts/ omitted",
        "moderate",
        "Giữ rõ âm cuối số nhiều /s/ sau cụm /mənt/.",
    ),
    "society": (
        "/səˈsaɪ.ə.ti/",
        "Diphthong /aɪ/ shortened",
        "minor",
        "Nhấn trọng âm vào âm tiết thứ 2 (-SAɪ-) và mở khẩu hình rõ.",
    ),
}


class MockPronunciationProvider(PronunciationProvider):
    """Deterministic pronunciation assessor grounded in real STT word timestamps."""

    def __init__(self, provider_version: str = "mock-pronunciation-v1") -> None:
        self.provider_version = provider_version

    async def assess(
        self,
        audio_bytes: bytes,
        stt_result: STTResult,
        mime_type: str = "audio/wav",
    ) -> PronunciationResult:
        issues: list[PronunciationIssue] = []
        seen_words: set[str] = set()

        for wt in stt_result.words:
            clean = re.sub(r"^[^A-Za-z']+|[^A-Za-z']+$", "", wt.word).lower()
            if not clean or clean in seen_words:
                continue
            if clean in _CURATED_PRONUNCIATION_TARGETS:
                ipa, observed, severity, suggestion_vi = _CURATED_PRONUNCIATION_TARGETS[clean]
                issues.append(
                    PronunciationIssue(
                        word=wt.word,
                        start_ms=wt.start_ms,
                        end_ms=wt.end_ms,
                        expected_ipa=ipa,
                        observed_issue=observed,
                        severity=severity,
                        confidence=round(max(0.5, min(0.98, wt.confidence)), 3),
                        suggestion_vi=suggestion_vi,
                    )
                )
                seen_words.add(clean)
                if len(issues) >= 3:
                    break

        # Fallback: pick the longest real word from stt_result.words if none matched curated targets
        if not issues and stt_result.words:
            longest = max(stt_result.words, key=lambda w: len(w.word))
            issues.append(
                PronunciationIssue(
                    word=longest.word,
                    start_ms=longest.start_ms,
                    end_ms=longest.end_ms,
                    expected_ipa=f"/{longest.word.lower()}/",
                    observed_issue="Slight consonant cluster softening and flat word stress",
                    severity="minor",
                    confidence=round(max(0.5, min(0.95, longest.confidence)), 3),
                    suggestion_vi=(
                        f"Chú ý nhấn trọng âm rõ ràng và phát âm đầy đủ phụ âm cuối của từ '{longest.word}'."
                    ),
                )
            )

        # Deterministic accuracy score based on ASR confidence and issue severity
        base_acc = 82.0 if stt_result.avg_confidence >= 0.8 else 72.0
        penalty = sum(4.0 if i.severity == "moderate" else (7.0 if i.severity == "major" else 2.0) for i in issues)
        overall_acc = round(max(40.0, min(98.0, base_acc - penalty)), 1)

        return PronunciationResult(
            issues=issues,
            overall_accuracy_score=overall_acc,
            provider_version=self.provider_version,
        )


class AzurePronunciationProvider(PronunciationProvider):
    """Async Azure Cognitive Services Speech Pronunciation Assessment REST adapter."""

    def __init__(
        self,
        subscription_key: str,
        region: str = "eastus",
        language: str = "en-US",
        timeout: float = 60.0,
    ) -> None:
        self.subscription_key = subscription_key
        self.region = region
        self.language = language
        self.timeout = timeout
        self.provider_version = f"azure-pronunciation:{region}"

    async def assess(
        self,
        audio_bytes: bytes,
        stt_result: STTResult,
        mime_type: str = "audio/wav",
    ) -> PronunciationResult:
        pron_config = {
            "ReferenceText": stt_result.punctuated_transcript or stt_result.raw_transcript,
            "GradingSystem": "HundredMark",
            "Granularity": "Phoneme",
            "Dimension": "Comprehensive",
        }
        pron_header = base64.b64encode(json.dumps(pron_config).encode("utf-8")).decode("ascii")

        url = (
            f"https://{self.region}.stt.speech.microsoft.com"
            f"/speech/recognition/conversation/cognitiveservices/v1"
        )
        headers = {
            "Ocp-Apim-Subscription-Key": self.subscription_key,
            "Content-Type": mime_type or "audio/wav",
            "Pronunciation-Assessment": pron_header,
        }
        params = {"language": self.language, "format": "detailed"}

        async with httpx.AsyncClient(timeout=self.timeout) as client:
            from app.production import reserve_call
            await reserve_call()
            resp = await client.post(url, headers=headers, params=params, content=audio_bytes)
            resp.raise_for_status()
            payload = resp.json()

        nbest = (payload.get("NBest") or [{}])[0]
        overall_acc = float(nbest.get("PronunciationAssessment", {}).get("AccuracyScore", 75.0))
        issues: list[PronunciationIssue] = []

        for item in nbest.get("Words") or []:
            word_acc = float(item.get("PronunciationAssessment", {}).get("AccuracyScore", 100.0))
            if word_acc >= 80.0:
                continue
            word_text = str(item.get("Word", ""))
            offset_ms = int(int(item.get("Offset", 0)) / 10_000)
            dur_ms = int(int(item.get("Duration", 0)) / 10_000)
            severity: Literal["minor", "moderate", "major"] = (
                "major" if word_acc < 50.0 else ("moderate" if word_acc < 68.0 else "minor")
            )
            issues.append(
                PronunciationIssue(
                    word=word_text,
                    start_ms=offset_ms,
                    end_ms=offset_ms + max(100, dur_ms),
                    expected_ipa=f"/{word_text.lower()}/",
                    observed_issue=f"Low phoneme accuracy ({word_acc:.0f}/100)",
                    severity=severity,
                    confidence=round(max(0.5, min(0.99, word_acc / 100.0)), 3),
                    suggestion_vi=f"Luyện phát âm chậm và rõ từng âm tiết của từ '{word_text}'.",
                )
            )

        return PronunciationResult(
            issues=issues[:8],
            overall_accuracy_score=round(overall_acc, 1),
            provider_version=self.provider_version,
        )
