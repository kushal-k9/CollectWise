"""Interfaces for the three AI stages. The agent and voice session depend only on these."""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol, TypeVar

import structlog

log = structlog.get_logger()
T = TypeVar("T")


class ProviderError(Exception):
    """Base class. `retryable` tells the caller whether trying again could help."""

    retryable = False

    def __init__(self, provider: str, message: str):
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.message = message


class ProviderTimeout(ProviderError):
    retryable = True


class ProviderUnavailable(ProviderError):
    retryable = True


class ProviderRateLimited(ProviderError):
    """The provider asked us to slow down. Not retried blindly: the caller decides whether to wait."""

    def __init__(self, provider: str, message: str, retry_after: float):
        super().__init__(provider, message)
        self.retry_after = retry_after


class ProviderRejected(ProviderError):
    """The provider understood the request and refused it; retrying will not change that."""


@dataclass(frozen=True)
class Transcription:
    text: str
    language: str | None = None
    # True when the provider's own signals say the audio probably held no speech.
    likely_silence: bool = False


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: str  # raw JSON as produced by the model; validated by the tool layer


@dataclass(frozen=True)
class LLMResult:
    text: str | None
    tool_calls: list[ToolCall] = field(default_factory=list)
    model: str | None = None


@dataclass(frozen=True)
class SynthesizedAudio:
    data: bytes
    mime_type: str


class STTProvider(Protocol):
    name: str

    async def transcribe(self, audio: bytes, mime_type: str) -> Transcription: ...


class LLMProvider(Protocol):
    name: str

    async def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]],
        *,
        force_tool: str | None = None,
    ) -> LLMResult: ...


class TTSProvider(Protocol):
    name: str

    async def synthesize(self, text: str) -> SynthesizedAudio: ...


async def call_with_retries(
    operation: Callable[[], Awaitable[T]],
    *,
    provider: str,
    timeout: float,
    retries: int,
) -> T:
    """Runs a provider call under a timeout, retrying transient failures with backoff."""
    attempt = 0
    while True:
        try:
            return await asyncio.wait_for(operation(), timeout)
        except TimeoutError as exc:
            error: ProviderError = ProviderTimeout(provider, f"no response within {timeout:.0f}s")
            error.__cause__ = exc
        except ProviderError as exc:
            error = exc
        if not error.retryable or attempt >= retries:
            raise error
        attempt += 1
        log.warning("provider_retry", provider=provider, attempt=attempt, error=error.message)
        await asyncio.sleep(0.4 * 2 ** (attempt - 1))
