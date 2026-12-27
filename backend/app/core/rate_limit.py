from collections.abc import Awaitable, Callable

import structlog
from fastapi import Request
from redis.exceptions import RedisError

from app.core.config import get_settings
from app.core.errors import RateLimitedError
from app.core.redis import get_redis

log = structlog.get_logger()


async def hit(key: str, limit: int, window_seconds: int) -> bool:
    """Fixed-window counter. Returns False once the limit is exceeded.

    If Redis is unreachable the request is allowed and the outage is logged; an
    unavailable cache should not take authentication down with it.
    """
    if not get_settings().rate_limit_enabled:
        return True
    try:
        redis = get_redis()
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, window_seconds)
        return count <= limit
    except RedisError as exc:
        log.warning("rate_limit_unavailable", error=str(exc))
        return True


def rate_limit(name: str, limit: int, window_seconds: int) -> Callable[[Request], Awaitable[None]]:
    async def dependency(request: Request) -> None:
        client = request.client.host if request.client else "unknown"
        if not await hit(f"rl:{name}:{client}", limit, window_seconds):
            raise RateLimitedError("Too many attempts. Please wait a moment and try again.")

    return dependency
