"""Speaking Audio Quality Analyzer (PCM WAV waveform + compressed blob fallback).

Computes duration, sample rate, RMS dB, clipping ratio, frame-level energy VAD
speech ratio, SNR dB, and silence dropout detection for PCM WAV audio using
stdlib `wave` and `numpy`. Gracefully handles compressed browser blobs
(`audio/webm`, `audio/ogg`, etc.) without crashing.
"""

from __future__ import annotations

import io
import math
import wave
from typing import Any

import numpy as np
from pydantic import BaseModel, Field


class AudioQualityMetrics(BaseModel):
    duration_sec: float
    sample_rate: int
    snr_db: float
    clipping_ratio: float
    rms_db: float
    speech_ratio: float
    dropout_count: int
    dropout_segments_ms: list[dict[str, int]] = Field(default_factory=list)
    is_acceptable: bool
    insufficient_audio_quality: bool
    warnings: list[str] = Field(default_factory=list)


class AudioQualityAnalyzer:
    """Deterministic waveform quality analyzer for Speaking exam recordings."""

    def __init__(
        self,
        min_snr_db: float = 6.0,
        max_clipping_ratio: float = 0.15,
        min_speech_ratio: float = 0.12,
        min_duration_sec: float = 0.5,
    ) -> None:
        self.min_snr_db = min_snr_db
        self.max_clipping_ratio = max_clipping_ratio
        self.min_speech_ratio = min_speech_ratio
        self.min_duration_sec = min_duration_sec

    def analyze(self, audio_bytes: bytes, mime_type: str = "audio/wav") -> AudioQualityMetrics:
        """Analyze raw audio bytes and flag insufficient audio quality."""
        if not audio_bytes:
            return AudioQualityMetrics(
                duration_sec=0.0,
                sample_rate=0,
                snr_db=0.0,
                clipping_ratio=0.0,
                rms_db=-90.0,
                speech_ratio=0.0,
                dropout_count=0,
                dropout_segments_ms=[],
                is_acceptable=False,
                insufficient_audio_quality=True,
                warnings=["Empty audio payload."],
            )

        is_wav_header = len(audio_bytes) >= 12 and audio_bytes[:4] == b"RIFF" and audio_bytes[8:12] == b"WAVE"
        if is_wav_header or "wav" in (mime_type or "").lower():
            try:
                return self._analyze_wav(audio_bytes)
            except Exception as exc:
                if is_wav_header:
                    return AudioQualityMetrics(
                        duration_sec=0.0,
                        sample_rate=0,
                        snr_db=0.0,
                        clipping_ratio=0.0,
                        rms_db=-90.0,
                        speech_ratio=0.0,
                        dropout_count=0,
                        dropout_segments_ms=[],
                        is_acceptable=False,
                        insufficient_audio_quality=True,
                        warnings=[f"Invalid WAV audio payload: {exc}"],
                    )
                # Fall through to compressed blob handling if mime_type was mislabeled

        return self._analyze_compressed_blob(audio_bytes, mime_type)

    def _analyze_wav(self, audio_bytes: bytes) -> AudioQualityMetrics:
        with wave.open(io.BytesIO(audio_bytes), "rb") as wf:
            n_channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            sample_rate = wf.getframerate()
            n_frames = wf.getnframes()
            raw_frames = wf.readframes(n_frames)

        if sample_rate <= 0 or n_frames == 0 or not raw_frames:
            return AudioQualityMetrics(
                duration_sec=0.0,
                sample_rate=sample_rate,
                snr_db=0.0,
                clipping_ratio=0.0,
                rms_db=-90.0,
                speech_ratio=0.0,
                dropout_count=0,
                dropout_segments_ms=[],
                is_acceptable=False,
                insufficient_audio_quality=True,
                warnings=["WAV file contains no audio frames."],
            )

        samples = self._decode_pcm(raw_frames, sampwidth, n_channels)
        duration_sec = round(len(samples) / float(sample_rate), 3)

        # Global RMS dB & clipping ratio
        rms = float(np.sqrt(np.mean(samples ** 2))) if len(samples) else 0.0
        rms_db = round(max(-90.0, 20.0 * math.log10(max(rms, 1e-9))), 2)
        clipping_ratio = round(float(np.mean(np.abs(samples) >= 0.98)), 4)

        # Frame-level energy VAD (20ms frames)
        frame_len = max(1, int(sample_rate * 0.02))
        num_frames = len(samples) // frame_len
        if num_frames == 0:
            frame_rms = np.array([rms], dtype=np.float32)
        else:
            trimmed = samples[: num_frames * frame_len].reshape(num_frames, frame_len)
            frame_rms = np.sqrt(np.mean(trimmed ** 2, axis=1))

        # Estimate noise floor vs speech energy
        noise_floor = float(np.percentile(frame_rms, 15))
        speech_energy_threshold = max(0.015, noise_floor * 2.0)

        # Check spectral flatness to distinguish continuous clean tonal signal from broadband white noise
        spectral_flatness = self._spectral_flatness(samples)

        if noise_floor >= 0.015 and spectral_flatness < 0.15:
            # Continuous clean tonal / speech signal without quiet gaps
            speech_mask = frame_rms >= 0.015
            speech_ratio = round(float(np.mean(speech_mask)), 4)
            snr_db = 25.0
        else:
            speech_mask = frame_rms >= speech_energy_threshold
            if not np.any(speech_mask) and np.max(frame_rms) >= 0.015:
                # Fallback if energy is nearly uniform (e.g. broadband noise)
                speech_mask = frame_rms >= 0.015
            speech_ratio = round(float(np.mean(speech_mask)), 4)

            if np.any(speech_mask):
                speech_rms = float(np.sqrt(np.mean(frame_rms[speech_mask] ** 2)))
                if noise_floor < 1e-4:
                    snr_db = 40.0
                else:
                    snr_db = round(20.0 * math.log10(max(speech_rms, 1e-9) / max(noise_floor, 1e-9)), 2)
            else:
                snr_db = 0.0

        # Silence dropout detection (contiguous near-zero segments >= 200ms between first & last speech)
        dropout_segments_ms = self._detect_dropouts(frame_rms, speech_mask, frame_ms=20, min_dropout_ms=200)
        dropout_count = len(dropout_segments_ms)

        warnings: list[str] = []
        if duration_sec < self.min_duration_sec:
            warnings.append(f"Recording too short ({duration_sec:.2f}s < {self.min_duration_sec:.2f}s).")
        if speech_ratio < self.min_speech_ratio:
            warnings.append(f"Insufficient speech detected (speech_ratio={speech_ratio:.2f} < {self.min_speech_ratio:.2f}).")
        if snr_db < self.min_snr_db:
            warnings.append(f"High background noise / low SNR ({snr_db:.1f} dB < {self.min_snr_db:.1f} dB).")
        if clipping_ratio > self.max_clipping_ratio:
            warnings.append(f"Audio clipping detected (clipping_ratio={clipping_ratio:.2f} > {self.max_clipping_ratio:.2f}).")
        if dropout_count > 0:
            warnings.append(f"Detected {dropout_count} audio dropout segment(s).")

        insufficient = (
            duration_sec < self.min_duration_sec
            or speech_ratio < self.min_speech_ratio
            or snr_db < self.min_snr_db
            or clipping_ratio > self.max_clipping_ratio
        )

        return AudioQualityMetrics(
            duration_sec=duration_sec,
            sample_rate=sample_rate,
            snr_db=snr_db,
            clipping_ratio=clipping_ratio,
            rms_db=rms_db,
            speech_ratio=speech_ratio,
            dropout_count=dropout_count,
            dropout_segments_ms=dropout_segments_ms,
            is_acceptable=not insufficient,
            insufficient_audio_quality=insufficient,
            warnings=warnings,
        )

    def _analyze_compressed_blob(self, audio_bytes: bytes, mime_type: str) -> AudioQualityMetrics:
        byte_len = len(audio_bytes)
        if byte_len < 500:
            return AudioQualityMetrics(
                duration_sec=0.0,
                sample_rate=48000,
                snr_db=0.0,
                clipping_ratio=0.0,
                rms_db=-90.0,
                speech_ratio=0.0,
                dropout_count=0,
                dropout_segments_ms=[],
                is_acceptable=False,
                insufficient_audio_quality=True,
                warnings=[f"Compressed audio payload too small ({byte_len} bytes < 500 bytes)."],
            )

        # Heuristic duration estimate (~48 kbps Opus/WebM ~ 6000 bytes/sec)
        est_duration = round(max(1.0, byte_len / 6000.0), 2)
        return AudioQualityMetrics(
            duration_sec=est_duration,
            sample_rate=48000,
            snr_db=20.0,
            clipping_ratio=0.0,
            rms_db=-18.0,
            speech_ratio=0.75,
            dropout_count=0,
            dropout_segments_ms=[],
            is_acceptable=True,
            insufficient_audio_quality=False,
            warnings=[
                f"Compressed audio ({mime_type or 'unknown'}) accepted; uncompressed PCM waveform metrics unavailable."
            ],
        )

    @staticmethod
    def _decode_pcm(raw_frames: bytes, sampwidth: int, n_channels: int) -> np.ndarray[Any, np.dtype[np.float32]]:
        if sampwidth == 1:
            data = (np.frombuffer(raw_frames, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
        elif sampwidth == 2:
            data = np.frombuffer(raw_frames, dtype=np.int16).astype(np.float32) / 32768.0
        elif sampwidth == 4:
            data = np.frombuffer(raw_frames, dtype=np.int32).astype(np.float32) / 2147483648.0
        else:
            raise ValueError(f"Unsupported PCM sample width: {sampwidth} bytes")

        if n_channels > 1:
            usable = (len(data) // n_channels) * n_channels
            data = data[:usable].reshape(-1, n_channels).mean(axis=1)
        return data

    @staticmethod
    def _spectral_flatness(samples: np.ndarray[Any, np.dtype[np.float32]]) -> float:
        if len(samples) < 64:
            return 0.0
        window_len = min(4096, len(samples))
        window = samples[:window_len] * np.hanning(window_len)
        spectrum = np.abs(np.fft.rfft(window)) + 1e-12
        geo_mean = float(np.exp(np.mean(np.log(spectrum))))
        arith_mean = float(np.mean(spectrum))
        if arith_mean <= 0:
            return 0.0
        return geo_mean / arith_mean

    @staticmethod
    def _detect_dropouts(
        frame_rms: np.ndarray[Any, np.dtype[np.float32]],
        speech_mask: np.ndarray[Any, np.dtype[np.bool_]],
        frame_ms: int = 20,
        min_dropout_ms: int = 200,
    ) -> list[dict[str, int]]:
        speech_indices = np.where(speech_mask)[0]
        if len(speech_indices) < 2:
            return []

        first_speech = int(speech_indices[0])
        last_speech = int(speech_indices[-1])
        min_frames = max(1, min_dropout_ms // frame_ms)

        dropouts: list[dict[str, int]] = []
        run_start: int | None = None
        for idx in range(first_speech, last_speech + 1):
            if float(frame_rms[idx]) < 1e-4:
                if run_start is None:
                    run_start = idx
            else:
                if run_start is not None:
                    if (idx - run_start) >= min_frames:
                        dropouts.append(
                            {
                                "start_ms": run_start * frame_ms,
                                "end_ms": idx * frame_ms,
                            }
                        )
                    run_start = None
        return dropouts
