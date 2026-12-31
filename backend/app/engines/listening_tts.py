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

_DIALOGUE_VOICE_POOL = [
    "en-GB-SoniaNeural",
    "en-GB-RyanNeural",
    "en-AU-NatashaNeural",
    "en-US-GuyNeural",
    "en-US-JennyNeural",
]

_TIMESTAMP_PREFIX_RE = re.compile(r"^\s*\[\d+(?::\d+)*(?:\.\d+)?\]\s*")
_SPEAKER_PREFIX_RE = re.compile(r"^([A-Za-z][A-Za-z0-9 ._-]{0,24}):\s+(.+)$")
_MAX_CHUNK_CHARS = 1800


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


def _split_long_text(text: str, max_chars: int = _MAX_CHUNK_CHARS) -> list[str]:
    if len(text) <= max_chars:
        return [text]
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0
    for sentence in re.split(r"(?<=[.!?])\s+|\n+", text):
        part = sentence.strip()
        if not part:
            continue
        if current and current_len + len(part) + 1 > max_chars:
            chunks.append(" ".join(current))
            current = [part]
            current_len = len(part)
        else:
            current.append(part)
            current_len += len(part) + 1
    if current:
        chunks.append(" ".join(current))
    return chunks or [text[:max_chars]]


def _build_tts_segments(
    cleaned_text: str,
    default_voice: str,
    explicit_voice: bool,
) -> list[tuple[str, str]]:
    """Parse optional `Speaker: utterance` lines into `(voice, text)` chunks."""
    lines = [line.strip() for line in cleaned_text.splitlines() if line.strip()]
    parsed: list[tuple[str | None, str]] = []
    speakers_seen: list[str] = []

    for line in lines:
        m = _SPEAKER_PREFIX_RE.match(line)
        if m:
            speaker = m.group(1).strip()
            utterance = m.group(2).strip()
            if utterance:
                key = speaker.casefold()
                if key not in speakers_seen:
                    speakers_seen.append(key)
                parsed.append((key, utterance))
                continue
        parsed.append((None, line))

    # Only assign distinct voices when multiple speakers are detected and caller didn't force one voice
    use_multi_speaker = (len(speakers_seen) >= 2) and (not explicit_voice)
    speaker_voice_map: dict[str, str] = {}
    if use_multi_speaker:
        pool_idx = 0
        for sp in speakers_seen:
            if sp in ("narrator", "announcer", "examiner"):
                speaker_voice_map[sp] = "en-GB-RyanNeural"
            else:
                speaker_voice_map[sp] = _DIALOGUE_VOICE_POOL[
                    pool_idx % len(_DIALOGUE_VOICE_POOL)
                ]
                pool_idx += 1

    # Merge consecutive turns with the same voice up to _MAX_CHUNK_CHARS
    merged: list[tuple[str, str]] = []
    for sp, utterance in parsed:
        voice = (
            speaker_voice_map.get(sp, default_voice)
            if (use_multi_speaker and sp is not None)
            else default_voice
        )
        for piece in _split_long_text(utterance, _MAX_CHUNK_CHARS):
            if merged and merged[-1][0] == voice and len(merged[-1][1]) + len(piece) + 1 <= _MAX_CHUNK_CHARS:
                merged[-1] = (voice, f"{merged[-1][1]} {piece}")
            else:
                merged.append((voice, piece))

    return merged


async def _synthesize_with_edge_tts(
    text: str,
    voice: str,
    rate: float,
    timeout_seconds: float = 60.0,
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
            timeout=90,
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
                    timeout=90,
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
    segments = _build_tts_segments(
        cleaned,
        default_voice=resolved_voice,
        explicit_voice=voice is not None,
    )

    try:
        if len(segments) == 1:
            seg_voice, seg_text = segments[0]
            audio_bytes = await _synthesize_with_edge_tts(
                text=seg_text,
                voice=seg_voice,
                rate=clamped_rate,
            )
        else:
            sem = asyncio.Semaphore(3)

            async def _run_seg(seg_voice: str, seg_text: str) -> bytes:
                async with sem:
                    return await _synthesize_with_edge_tts(
                        text=seg_text,
                        voice=seg_voice,
                        rate=clamped_rate,
                    )

            part_bytes = await asyncio.gather(
                *(_run_seg(v, t) for v, t in segments)
            )
            audio_bytes = b"".join(part_bytes)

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
    plain_spoken = "\n".join(seg_text for _, seg_text in segments)
    try:
        audio_bytes, mime_type, extension = await asyncio.to_thread(
            _synthesize_with_espeak_sync,
            plain_spoken,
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
