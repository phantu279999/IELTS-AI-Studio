"""Speech-to-Text (STT) Provider abstraction and adapters for IELTS Speaking.

Includes:
- `MockSTTProvider`: deterministic, zero-cost IELTS Speaking transcript +
  word-level timestamps + realistic pauses/fillers + configurable
  `forced_confidence` for guardrail testing.
- `WhisperSTTProvider`: async OpenAI Whisper API adapter (`httpx`).
- `DeepgramSTTProvider`: async Deepgram Nova-2 API adapter (`httpx`).
"""

from __future__ import annotations

import hashlib
import math
import re
from abc import ABC, abstractmethod
from typing import Any

import httpx
from openai import AsyncOpenAI
from pydantic import BaseModel, Field


class WordTimestamp(BaseModel):
    word: str
    start_ms: int
    end_ms: int
    confidence: float  # 0.0 - 1.0


class STTResult(BaseModel):
    raw_transcript: str
    punctuated_transcript: str
    words: list[WordTimestamp] = Field(default_factory=list)
    avg_confidence: float
    duration_ms: int
    provider_version: str


class STTProvider(ABC):
    provider_version: str

    @abstractmethod
    async def transcribe(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        prompt_hint: str | None = None,
    ) -> STTResult:
        """Transcribe audio bytes into text with word-level timestamps."""


# Curated realistic IELTS Speaking mock responses keyed by theme
_MOCK_RESPONSES: list[tuple[tuple[str, ...], str]] = [
    (
        ("morning", "routine", "daily", "wake", "schedule"),
        (
            "Well, on a typical weekday I usually wake up around six thirty and, um, "
            "check my schedule before making a cup of coffee. After that, I spend about "
            "twenty minutes reading technology news because it helps me stay informed. "
            "Actually, keeping a consistent morning routine makes my whole day much more productive."
        ),
    ),
    (
        ("technology", "phone", "app", "device", "digital", "internet"),
        (
            "I rely on technology quite heavily in my daily life, especially my smartphone "
            "and laptop. For example, I use productivity apps to organize my study schedule, "
            "and, like, I listen to English podcasts during my commute. However, I try to "
            "limit my screen time in the evening so it does not affect my sleep quality."
        ),
    ),
    (
        ("describe", "cue", "helpful", "helped", "useful", "skill"),
        (
            "I would like to talk about a note-taking application that has been genuinely "
            "helpful for my academic studies. I first discovered it about two years ago when "
            "I was preparing for university exams, and, um, I was struggling to manage a huge "
            "volume of reading materials. What I appreciate most is how it allows me to link "
            "related ideas together and review vocabulary through spaced repetition. "
            "Actually, it has completely transformed the way I organize complex information "
            "and reduced my exam anxiety significantly."
        ),
    ),
    (
        ("society", "future", "education", "environment", "work", "impact"),
        (
            "That is an interesting question. On the one hand, rapid technological development "
            "has made education and remote work far more accessible for people around the world. "
            "On the other hand, um, there are legitimate concerns about job displacement and "
            "social isolation. Therefore, governments and schools should focus on teaching "
            "critical thinking and digital literacy so citizens can adapt effectively."
        ),
    ),
]

_DEFAULT_MOCK_TRANSCRIPT = (
    "Well, I think this is a very interesting topic in modern society. "
    "In my daily experience, um, people increasingly rely on digital technology "
    "to organize their schedule and communicate efficiently. Actually, while there "
    "are clear advantages in terms of convenience, we also need to maintain a healthy "
    "balance and stay mindful of how we spend our time."
)


class MockSTTProvider(STTProvider):
    """Deterministic, zero-cost STT provider for local dev, CI, and guardrail tests."""

    def __init__(
        self,
        forced_confidence: float | None = None,
        provider_version: str = "mock-stt-v1",
    ) -> None:
        self.forced_confidence = forced_confidence
        self.provider_version = provider_version

    async def transcribe(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        prompt_hint: str | None = None,
    ) -> STTResult:
        transcript = self._select_transcript(prompt_hint, audio_bytes)
        raw_tokens = re.findall(r"[A-Za-z0-9']+", transcript)
        raw_transcript = " ".join(tok.lower() for tok in raw_tokens)

        words: list[WordTimestamp] = []
        cursor_ms = 200
        for idx, token in enumerate(raw_tokens):
            word_dur = max(180, min(620, 140 + len(token) * 45))
            start_ms = cursor_ms
            end_ms = start_ms + word_dur

            if self.forced_confidence is not None:
                conf = round(max(0.0, min(1.0, self.forced_confidence)), 3)
            else:
                # Deterministic realistic confidence in [0.85, 0.97]
                conf = round(0.87 + ((idx * 7) % 10) * 0.01, 3)

            words.append(
                WordTimestamp(
                    word=token,
                    start_ms=start_ms,
                    end_ms=end_ms,
                    confidence=conf,
                )
            )

            # Inject deterministic realistic pauses (including >500ms and >1000ms)
            if token.lower() in {"um", "uh", "like"}:
                gap_ms = 650
            elif idx > 0 and idx % 18 == 0:
                gap_ms = 1150
            elif idx > 0 and idx % 9 == 0:
                gap_ms = 580
            else:
                gap_ms = 90
            cursor_ms = end_ms + gap_ms

        duration_ms = (words[-1].end_ms + 250) if words else 0
        avg_conf = (
            round(sum(w.confidence for w in words) / len(words), 3)
            if words
            else (self.forced_confidence if self.forced_confidence is not None else 0.0)
        )

        return STTResult(
            raw_transcript=raw_transcript,
            punctuated_transcript=transcript,
            words=words,
            avg_confidence=avg_conf,
            duration_ms=duration_ms,
            provider_version=self.provider_version,
        )

    @staticmethod
    def _select_transcript(prompt_hint: str | None, audio_bytes: bytes) -> str:
        if prompt_hint:
            lower = prompt_hint.lower()
            for keywords, text in _MOCK_RESPONSES:
                if any(k in lower for k in keywords):
                    return text
        if audio_bytes:
            idx = hashlib.sha256(audio_bytes[:256]).digest()[0] % len(_MOCK_RESPONSES)
            return _MOCK_RESPONSES[idx][1]
        return _DEFAULT_MOCK_TRANSCRIPT


class WhisperSTTProvider(STTProvider):
    """Async OpenAI Whisper transcription provider with word-level timestamps."""

    def __init__(
        self,
        api_key: str,
        model: str = "whisper-1",
        base_url: str = "https://api.openai.com/v1",
        timeout: float = 60.0,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.provider_version = f"openai-whisper:{model}"

    async def transcribe(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        prompt_hint: str | None = None,
    ) -> STTResult:
        ext = "webm" if "webm" in mime_type else ("ogg" if "ogg" in mime_type else "wav")
        files = {"file": (f"recording.{ext}", audio_bytes, mime_type)}
        data: list[tuple[str, str]] = [
            ("model", self.model),
            ("response_format", "verbose_json"),
            ("timestamp_granularities[]", "word"),
        ]
        if prompt_hint:
            data.append(("prompt", prompt_hint[:200]))

        headers = {"Authorization": f"Bearer {self.api_key}"}
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            from app.production import reserve_call
            await reserve_call()
            resp = await client.post(
                f"{self.base_url}/audio/transcriptions",
                headers=headers,
                data=data,
                files=files,
            )
            resp.raise_for_status()
            payload = resp.json()

        punctuated = (payload.get("text") or "").strip()
        raw_words = payload.get("words") or []
        words = [
            WordTimestamp(
                word=str(item.get("word", "")).strip(),
                start_ms=int(float(item.get("start", 0.0)) * 1000),
                end_ms=int(float(item.get("end", 0.0)) * 1000),
                confidence=round(float(item.get("probability", 0.9)), 3),
            )
            for item in raw_words
            if str(item.get("word", "")).strip()
        ]
        raw_transcript = " ".join(w.word.lower() for w in words) or punctuated.lower()
        duration_ms = int(float(payload.get("duration", 0.0)) * 1000) or (words[-1].end_ms if words else 0)
        avg_conf = round(sum(w.confidence for w in words) / len(words), 3) if words else 0.9

        return STTResult(
            raw_transcript=raw_transcript,
            punctuated_transcript=punctuated,
            words=words,
            avg_confidence=avg_conf,
            duration_ms=duration_ms,
            provider_version=self.provider_version,
        )


class DeepgramSTTProvider(STTProvider):
    """Async Deepgram Nova-2 transcription provider with word-level timestamps."""

    def __init__(
        self,
        api_key: str,
        model: str = "nova-2",
        base_url: str = "https://api.deepgram.com/v1",
        timeout: float = 60.0,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.provider_version = f"deepgram:{model}"

    async def transcribe(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        prompt_hint: str | None = None,
    ) -> STTResult:
        headers = {
            "Authorization": f"Token {self.api_key}",
            "Content-Type": mime_type or "audio/wav",
        }
        params = {
            "model": self.model,
            "punctuate": "true",
            "smart_format": "true",
            "filler_words": "true",
        }
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            from app.production import reserve_call
            await reserve_call()
            resp = await client.post(
                f"{self.base_url}/listen",
                headers=headers,
                params=params,
                content=audio_bytes,
            )
            resp.raise_for_status()
            payload = resp.json()

        channel = payload["results"]["channels"][0]["alternatives"][0]
        punctuated = (channel.get("transcript") or "").strip()
        raw_words = channel.get("words") or []
        words = [
            WordTimestamp(
                word=str(item.get("punctuated_word") or item.get("word", "")).strip(),
                start_ms=int(float(item.get("start", 0.0)) * 1000),
                end_ms=int(float(item.get("end", 0.0)) * 1000),
                confidence=round(float(item.get("confidence", 0.9)), 3),
            )
            for item in raw_words
            if str(item.get("word", "")).strip()
        ]
        raw_transcript = " ".join(str(item.get("word", "")).lower() for item in raw_words).strip() or punctuated.lower()
        duration_ms = int(float(payload.get("metadata", {}).get("duration", 0.0)) * 1000) or (
            words[-1].end_ms if words else 0
        )
        avg_conf = round(float(channel.get("confidence", 0.0)), 3) if words else 0.0

        return STTResult(
            raw_transcript=raw_transcript,
            punctuated_transcript=punctuated,
            words=words,
            avg_confidence=avg_conf,
            duration_ms=duration_ms,
            provider_version=self.provider_version,
        )


class GroqSTTProvider(STTProvider):
    """Async Groq Whisper STT provider (`whisper-large-v3-turbo`) with word-level timestamps."""

    def __init__(
        self,
        api_key: str,
        model: str = "whisper-large-v3-turbo",
        *,
        base_url: str = "https://api.groq.com/openai/v1",
        timeout: float = 60.0,
        client: Any | None = None,
    ) -> None:
        if not api_key and client is None:
            raise ValueError("GROQ_API_KEY is required when using GroqSTTProvider.")
        self.api_key = api_key
        self.model = model
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.provider_version = f"groq-stt:{model}"
        self._client = (
            client
            if client is not None
            else AsyncOpenAI(
                max_retries=0,
                api_key=api_key,
                base_url=self.base_url,
                timeout=timeout,
            )
        )

    @staticmethod
    def _extract_attr(obj: Any, key: str, default: Any = None) -> Any:
        if isinstance(obj, dict):
            return obj.get(key, default)
        return getattr(obj, key, default)

    async def transcribe(
        self,
        audio_bytes: bytes,
        mime_type: str = "audio/wav",
        prompt_hint: str | None = None,
    ) -> STTResult:
        ext = "webm" if "webm" in mime_type else ("ogg" if "ogg" in mime_type else "wav")
        kwargs: dict[str, Any] = {
            "model": self.model,
            "file": (f"recording.{ext}", audio_bytes, mime_type or "audio/wav"),
            "response_format": "verbose_json",
            "timestamp_granularities": ["word"],
        }
        if prompt_hint:
            kwargs["prompt"] = prompt_hint[:200]

        from app.production import reserve_call
        await reserve_call()
        resp = await self._client.audio.transcriptions.create(**kwargs)

        punctuated = str(self._extract_attr(resp, "text", "") or "").strip()
        raw_words = self._extract_attr(resp, "words", None) or []
        raw_segments = self._extract_attr(resp, "segments", None) or []

        # Estimate fallback confidence from segment avg_logprob if per-word probability is absent
        seg_conf = 0.9
        if raw_segments:
            logprobs = [
                float(self._extract_attr(seg, "avg_logprob", -0.15))
                for seg in raw_segments
                if self._extract_attr(seg, "avg_logprob", None) is not None
            ]
            if logprobs:
                mean_lp = sum(logprobs) / len(logprobs)
                seg_conf = round(max(0.05, min(0.99, math.exp(mean_lp))), 3)

        words: list[WordTimestamp] = []
        for item in raw_words:
            w_text = str(self._extract_attr(item, "word", "") or "").strip()
            if not w_text:
                continue
            start_sec = float(self._extract_attr(item, "start", 0.0) or 0.0)
            end_sec = float(self._extract_attr(item, "end", start_sec) or start_sec)
            prob = self._extract_attr(item, "probability", None)
            if prob is None:
                prob = self._extract_attr(item, "confidence", None)
            conf = round(max(0.0, min(1.0, float(prob))), 3) if prob is not None else seg_conf
            words.append(
                WordTimestamp(
                    word=w_text,
                    start_ms=max(0, int(round(start_sec * 1000))),
                    end_ms=max(0, int(round(end_sec * 1000))),
                    confidence=conf,
                )
            )

        raw_transcript = " ".join(w.word.lower() for w in words) or punctuated.lower()
        duration_val = self._extract_attr(resp, "duration", 0.0) or 0.0
        duration_ms = int(round(float(duration_val) * 1000)) or (words[-1].end_ms if words else 0)
        avg_conf = (
            round(sum(w.confidence for w in words) / len(words), 3)
            if words
            else seg_conf
        )

        return STTResult(
            raw_transcript=raw_transcript,
            punctuated_transcript=punctuated,
            words=words,
            avg_confidence=avg_conf,
            duration_ms=duration_ms,
            provider_version=self.provider_version,
        )
