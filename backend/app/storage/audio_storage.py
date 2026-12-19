from __future__ import annotations

import mimetypes
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path

from app.config import settings

_SAFE_SEGMENT_RE = re.compile(r"[^A-Za-z0-9._-]+")


def _sanitize_segment(value: str) -> str:
    cleaned = _SAFE_SEGMENT_RE.sub("_", Path(value).name).strip("._")
    if not cleaned:
        raise ValueError(f"Invalid storage path segment: {value!r}")
    return cleaned


def extension_for_mime(mime_type: str) -> str:
    mt = (mime_type or "").split(";")[0].strip().lower()
    mapping = {
        "audio/wav": ".wav",
        "audio/x-wav": ".wav",
        "audio/wave": ".wav",
        "audio/webm": ".webm",
        "audio/ogg": ".ogg",
        "audio/mpeg": ".mp3",
        "audio/mp4": ".m4a",
        "audio/aac": ".aac",
    }
    if mt in mapping:
        return mapping[mt]
    guessed = mimetypes.guess_extension(mt)
    return guessed or ".webm"


def mime_for_filename(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    mapping = {
        ".wav": "audio/wav",
        ".webm": "audio/webm",
        ".ogg": "audio/ogg",
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".aac": "audio/aac",
    }
    if ext in mapping:
        return mapping[ext]
    guessed, _ = mimetypes.guess_type(filename)
    return guessed or "application/octet-stream"


@dataclass(frozen=True)
class StoredAudio:
    storage_path: str
    audio_url: str
    filename: str
    mime_type: str
    size_bytes: int


class AudioStorage(ABC):
    """Abstract storage interface for Speaking audio recordings."""

    @abstractmethod
    async def save(
        self,
        session_id: str,
        filename: str,
        data: bytes,
        mime_type: str = "audio/wav",
    ) -> StoredAudio: ...

    @abstractmethod
    async def load(self, storage_path: str) -> bytes: ...

    @abstractmethod
    async def load_by_session_filename(self, session_id: str, filename: str) -> bytes: ...

    @abstractmethod
    async def delete(self, storage_path: str) -> None: ...


class LocalDiskAudioStorage(AudioStorage):
    """Stores Speaking audio recordings on local disk under `<base_dir>/<session_id>/<filename>`."""

    def __init__(self, base_dir: str | Path) -> None:
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_target(self, session_id: str, filename: str) -> tuple[str, str, Path]:
        safe_session = _sanitize_segment(session_id)
        safe_filename = _sanitize_segment(filename)
        session_dir = self.base_dir / safe_session
        session_dir.mkdir(parents=True, exist_ok=True)
        target = (session_dir / safe_filename).resolve()
        if not str(target).startswith(str(self.base_dir)):
            raise ValueError("Resolved path escapes storage base directory")
        return safe_session, safe_filename, target

    async def save(
        self,
        session_id: str,
        filename: str,
        data: bytes,
        mime_type: str = "audio/wav",
    ) -> StoredAudio:
        safe_session, safe_filename, target = self._resolve_target(session_id, filename)
        target.write_bytes(data)
        rel_path = f"{safe_session}/{safe_filename}"
        audio_url = f"/api/v1/speaking/audio/{safe_session}/{safe_filename}"
        return StoredAudio(
            storage_path=rel_path,
            audio_url=audio_url,
            filename=safe_filename,
            mime_type=mime_type,
            size_bytes=len(data),
        )

    async def load(self, storage_path: str) -> bytes:
        candidate = (self.base_dir / storage_path).resolve()
        if not str(candidate).startswith(str(self.base_dir)):
            raise ValueError("Invalid storage path")
        if not candidate.exists():
            raise FileNotFoundError(f"Audio file not found: {storage_path}")
        return candidate.read_bytes()

    async def load_by_session_filename(self, session_id: str, filename: str) -> bytes:
        safe_session = _sanitize_segment(session_id)
        safe_filename = _sanitize_segment(filename)
        return await self.load(f"{safe_session}/{safe_filename}")

    async def delete(self, storage_path: str) -> None:
        candidate = (self.base_dir / storage_path).resolve()
        if str(candidate).startswith(str(self.base_dir)) and candidate.exists():
            candidate.unlink()


class S3AudioStorage(AudioStorage):
    """S3-compatible AudioStorage adapter stub (falls back cleanly when boto3/bucket is not configured)."""

    def __init__(
        self,
        bucket_name: str,
        region: str = "us-east-1",
        endpoint_url: str | None = None,
    ) -> None:
        self.bucket_name = bucket_name
        self.region = region
        self.endpoint_url = endpoint_url

    def _get_client(self):
        try:
            import boto3  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "boto3 is required for S3AudioStorage; install boto3 or set AUDIO_STORAGE_BACKEND=local"
            ) from exc
        return boto3.client(
            "s3",
            region_name=self.region,
            endpoint_url=self.endpoint_url,
        )

    async def save(
        self,
        session_id: str,
        filename: str,
        data: bytes,
        mime_type: str = "audio/wav",
    ) -> StoredAudio:
        safe_session = _sanitize_segment(session_id)
        safe_filename = _sanitize_segment(filename)
        key = f"speaking/{safe_session}/{safe_filename}"
        client = self._get_client()
        client.put_object(
            Bucket=self.bucket_name,
            Key=key,
            Body=data,
            ContentType=mime_type,
        )
        return StoredAudio(
            storage_path=key,
            audio_url=f"/api/v1/speaking/audio/{safe_session}/{safe_filename}",
            filename=safe_filename,
            mime_type=mime_type,
            size_bytes=len(data),
        )

    async def load(self, storage_path: str) -> bytes:
        client = self._get_client()
        obj = client.get_object(Bucket=self.bucket_name, Key=storage_path)
        return obj["Body"].read()

    async def load_by_session_filename(self, session_id: str, filename: str) -> bytes:
        safe_session = _sanitize_segment(session_id)
        safe_filename = _sanitize_segment(filename)
        return await self.load(f"speaking/{safe_session}/{safe_filename}")

    async def delete(self, storage_path: str) -> None:
        client = self._get_client()
        client.delete_object(Bucket=self.bucket_name, Key=storage_path)


def get_audio_storage() -> AudioStorage:
    """Return the configured AudioStorage backend."""
    if settings.audio_storage_backend.lower() == "s3" and settings.s3_bucket_name:
        return S3AudioStorage(
            bucket_name=settings.s3_bucket_name,
            region=settings.s3_region,
            endpoint_url=settings.s3_endpoint_url,
        )
    return LocalDiskAudioStorage(settings.audio_storage_dir)
