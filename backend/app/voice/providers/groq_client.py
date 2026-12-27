import re
from functools import lru_cache

import groq

from app.core.config import get_settings
from app.voice.providers.base import (
    ProviderError,
    ProviderRateLimited,
    ProviderRejected,
    ProviderTimeout,
    ProviderUnavailable,
)


@lru_cache
def get_groq_client() -> groq.AsyncGroq:
    # Retries are handled by call_with_retries so that they are counted and logged in one place.
    return groq.AsyncGroq(api_key=get_settings().groq_api_key, max_retries=0)


def translate_error(provider: str, exc: groq.APIError) -> ProviderError:
    if isinstance(exc, groq.APITimeoutError):
        return ProviderTimeout(provider, "request timed out")
    if isinstance(exc, groq.APIConnectionError):
        return ProviderUnavailable(provider, "could not reach Groq")
    if isinstance(exc, groq.APIStatusError):
        detail = _detail(exc)
        if exc.status_code == 429:
            return ProviderRateLimited(provider, f"rate limited: {detail}", _retry_after(exc, detail))
        if exc.status_code >= 500:
            return ProviderUnavailable(provider, f"HTTP {exc.status_code}: {detail}")
        if "tool_use_failed" in detail or "Failed to call a function" in detail:
            # The model produced a malformed tool call. A second attempt usually succeeds.
            return ProviderUnavailable(provider, f"malformed tool call: {detail}")
        return ProviderRejected(provider, f"HTTP {exc.status_code}: {detail}")
    return ProviderUnavailable(provider, str(exc))


def _retry_after(exc: groq.APIStatusError, detail: str) -> float:
    header = exc.response.headers.get("retry-after")
    if header:
        try:
            return float(header)
        except ValueError:
            pass
    stated = re.search(r"try again in (?:(\d+)m)?([\d.]+)s", detail)
    if stated:
        return int(stated.group(1) or 0) * 60 + float(stated.group(2))
    return 5.0


def _detail(exc: groq.APIStatusError) -> str:
    body = exc.body
    if isinstance(body, dict):
        error = body.get("error")
        if isinstance(error, dict):
            return f"{error.get('code', '')} {error.get('message', '')}".strip()[:300]
    return str(exc)[:300]
