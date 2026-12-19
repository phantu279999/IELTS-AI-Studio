"""Listening Text-to-Speech engine: primary edge-tts with local espeak-ng fallback."""
from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from typing import Literal

logger = logging.getLogger(__name__)

LISTENING_TTS_VOICES: dict[str, dict[str, str]] = {
    "en-GB-SoniaNeural": {"label": "Anh - Anh (Nữ · Sonia)", "espeak_voice": "en-gb"},
    "en-GB-RyanNeural": {"label": "Anh - Anh (Nam · Ryan)", "espeak_voice": "en-gb"},
    "en-US-JennyNeural": {"label": "Anh - Mỹ (Nữ · Jenny)", "espeak_voice": "en-us"},
    "en-US-GuyNeural": {"label": "Anh - Mỹ (Nam · Guy)", "espeak_voice": "en-us"},
    "en-AU-NatashaNeural": {"label": "Anh - Úc (Nữ · Natasha)", "espeak_voice": "en-gb"},
}
DEFAULT_LISTENING_VOICE = "en-GB-SoniaNeural"

_TIMESTAMP_PREFIX_RE = re.compile(r"^\s*\[\d+(?::\d+)*(?:\.\d+)?\]\s*")


@dataclass(frozen=True)
class ListeningTTSResult:
    audio_bytes: bytes
    mime_type: str
    extension: str
    engine: Literal["edge-tts", "espeak-ng"]
    voice: str


def clean_transcript_for_tts(text: str) -> str:
    """Normalize whitespace and strip line-leading timestamp markers like [00:15]."""
    cleaned_lines: list[str] = []
    for line in (text or "").splitlines():
        stripped = _TIMESTAMP_PREFIX_RE.sub("", line).strip()
        if stripped:
            cleaned_lines.append(stripped)
    return "\n".join(cleaned_lines).strip()


def normalize_voice(voice: str | None) -> str:
    if voice and voice in LISTENING_TTS_VOICES:
        return voice
    return DEFAULT_LISTENING_VOICE


def _format_edge_rate(rate: float) -> str:
    pct = int(round((rate - 1.0) * 100))
    return f"{pct:+d}%"


async def _synthesize_with_edge_tts(
    text: str,
    voice: str,
    rate: float,
    timeout_seconds: float = 45.0,
) -> bytes:
    import edge_tts  # type: ignore[import-not-found]

    async def _collect() -> bytes:
        communicate = edge_tts.Communicate(
            text=text,
            voice=voice,
            rate=_format_edge_rate(rate),
        )
        chunks: list[bytes] = []
        async for chunk in communicate.stream():
            if chunk.get("type") == "audio" and chunk.get("data"):
                chunks.append(chunk["data"])
        return b"".join(chunks)

    audio = await asyncio.wait_for(_collect(), timeout=timeout_seconds)
    if len(audio) < 100:
        raise RuntimeError("edge-tts returned empty audio")
    return audio


def _synthesize_with_espeak_sync(
    text: str,
    espeak_voice: str,
    rate: float,
) -> tuple[bytes, str, str]:
    engine = shutil.which("espeak-ng") or shutil.which("espeak")
    if not engine:
        raise RuntimeError("espeak-ng is not installed on this server")

    wpm = max(100, min(240, int(round(150 * rate))))
    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        wav_path = tmp_dir / "speech.wav"
        subprocess.run(
            [engine, "-v", espeak_voice, "-s", str(wpm), "--stdin", "-w", str(wav_path)],
            input=text.encode("utf-8"),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=45,
            check=True,
        )
        wav_bytes = wav_path.read_bytes()
        if not wav_bytes.startswith(b"RIFF") or len(wav_bytes) < 100:
            raise RuntimeError("espeak-ng produced invalid WAV output")

        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg:
            mp3_path = tmp_dir / "speech.mp3"
            try:
                subprocess.run(
                    [
                        ffmpeg,
                        "-y",
                        "-v",
                        "error",
                        "-i",
                        str(wav_path),
                        "-ac",
                        "1",
                        "-ar",
                        "22050",
                        "-b:a",
                        "64k",
                        str(mp3_path),
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=45,
                    check=True,
                )
                mp3_bytes = mp3_path.read_bytes()
                if len(mp3_bytes) >= 100:
                    return mp3_bytes, "audio/mpeg", ".mp3"
            except (OSError, subprocess.SubprocessError) as exc:
                logger.warning("ffmpeg conversion failed after espeak-ng, returning WAV: %s", exc)

        return wav_bytes, "audio/wav", ".wav"


async def synthesize_listening_audio(
    text: str,
    voice: str | None = None,
    rate: float = 1.0,
) -> ListeningTTSResult:
    """Generate Listening audio from transcript using edge-tts with espeak-ng fallback."""
    cleaned = clean_transcript_for_tts(text)
    if len(cleaned) < 2:
        raise ValueError("Transcript quá ngắn hoặc trống, không thể tạo audio.")

    resolved_voice = normalize_voice(voice)
    clamped_rate = max(0.75, min(1.5, float(rate)))

    try:
        audio_bytes = await _synthesize_with_edge_tts(
            text=cleaned,
            voice=resolved_voice,
            rate=clamped_rate,
        )
        return ListeningTTSResult(
            audio_bytes=audio_bytes,
            mime_type="audio/mpeg",
            extension=".mp3",
            engine="edge-tts",
            voice=resolved_voice,
        )
    except Exception as edge_exc:
        logger.warning(
            "edge-tts synthesis failed (%s: %s); falling back to espeak-ng",
            type(edge_exc).__name__,
            edge_exc,
        )

    espeak_voice = LISTENING_TTS_VOICES[resolved_voice]["espeak_voice"]
    try:
        audio_bytes, mime_type, extension = await asyncio.to_thread(
            _synthesize_with_espeak_sync,
            cleaned,
            espeak_voice,
            clamped_rate,
        )
    except Exception as fallback_exc:
        logger.error("espeak-ng fallback synthesis failed: %s", fallback_exc)
        raise RuntimeError(
            "Không thể tạo audio từ văn bản (cả edge-tts và espeak-ng đều thất bại)."
        ) from fallback_exc

    return ListeningTTSResult(
        audio_bytes=audio_bytes,
        mime_type=mime_type,
        extension=extension,
        engine="espeak-ng",
        voice=espeak_voice,
    )
