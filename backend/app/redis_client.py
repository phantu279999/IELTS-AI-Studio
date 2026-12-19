from __future__ import annotations

import json
import logging
from typing import Any

from app.config import settings

logger = logging.getLogger(__name__)

try:
    import redis.asyncio as aioredis
except ImportError:  # pragma: no cover
    aioredis = None  # type: ignore[assignment]


class GracefulRedisClient:
    """Async Redis wrapper that degrades gracefully to no-op if Redis is unavailable."""

    def __init__(self, url: str) -> None:
        self._url = url
        self._client: Any = None
        self._disabled = False

    async def connect(self) -> None:
        if aioredis is None or not self._url:
            self._disabled = True
            return
        try:
            client = aioredis.from_url(
                self._url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.5,
                socket_timeout=1.5,
            )
            await client.ping()
            self._client = client
            self._disabled = False
        except Exception as exc:
            logger.warning("Redis unavailable (%s); falling back to no-op cache.", exc)
            self._client = None
            self._disabled = True

    async def close(self) -> None:
        if self._client is not None:
            try:
                await self._client.aclose()
            except Exception:
                pass
            self._client = None

    @property
    def is_available(self) -> bool:
        return self._client is not None and not self._disabled

    async def ping(self):
        if not self.is_available:
            await self.connect()
        return self.is_available and await self._client.ping()

    async def hit(self, key):
        if not self.is_available:
            raise ConnectionError("Redis unavailable")
        return await self._client.eval(
            "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
            1, key)

    async def get_json(self, key: str) -> Any | None:
        if not self.is_available:
            return None
        try:
            raw = await self._client.get(key)
            return json.loads(raw) if raw is not None else None
        except Exception as exc:
            logger.debug("Redis get_json failed for %s: %s", key, exc)
            return None

    async def set_json(self, key: str, value: Any, ttl_seconds: int = 3600) -> bool:
        if not self.is_available:
            return False
        try:
            await self._client.set(key, json.dumps(value, default=str), ex=ttl_seconds)
            return True
        except Exception as exc:
            logger.debug("Redis set_json failed for %s: %s", key, exc)
            return False

    async def delete(self, key: str) -> None:
        if not self.is_available:
            return
        try:
            await self._client.delete(key)
        except Exception as exc:
            logger.debug("Redis delete failed for %s: %s", key, exc)


redis_client = GracefulRedisClient(settings.redis_url)
