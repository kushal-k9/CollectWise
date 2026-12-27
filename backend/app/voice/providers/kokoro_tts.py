import httpx

from app.core.config import Settings
from app.voice.providers.base import (
    ProviderRejected,
    ProviderTimeout,
    ProviderUnavailable,
    SynthesizedAudio,
    call_with_retries,
)

_MIME_TYPES = {
    "mp3": "audio/mpeg",
    "wav": "audio/wav",
    "opus": "audio/ogg",
    "flac": "audio/flac",
    "aac": "audio/aac",
}


class KokoroTTS:
    """Kokoro-82M served by a Kokoro-FastAPI container, which exposes an OpenAI-style speech endpoint."""

    def __init__(self, settings: Settings):
        self.name = "kokoro-82m"
        self._url = settings.kokoro_base_url.rstrip("/") + "/v1/audio/speech"
        self._voice = settings.kokoro_voice
        self._format = settings.kokoro_format
        self._timeout = settings.tts_timeout_seconds
        self._retries = settings.provider_max_retries
        self._client = httpx.AsyncClient(timeout=settings.tts_timeout_seconds)

    async def synthesize(self, text: str) -> SynthesizedAudio:
        payload = {"model": "kokoro", "input": text, "voice": self._voice, "response_format": self._format}

        async def call() -> SynthesizedAudio:
            try:
                response = await self._client.post(self._url, json=payload)
            except httpx.TimeoutException as exc:
                raise ProviderTimeout("kokoro", "request timed out") from exc
            except httpx.HTTPError as exc:
                raise ProviderUnavailable(
                    "kokoro", f"could not reach the Kokoro service ({exc.__class__.__name__})"
                ) from exc
            if response.status_code >= 500:
                raise ProviderUnavailable("kokoro", f"HTTP {response.status_code}")
            if response.status_code >= 400:
                raise ProviderRejected("kokoro", f"HTTP {response.status_code}: {response.text[:200]}")
            if not response.content:
                raise ProviderUnavailable("kokoro", "empty audio response")
            return SynthesizedAudio(
                response.content, _MIME_TYPES.get(self._format, "application/octet-stream")
            )

        return await call_with_retries(call, provider="kokoro", timeout=self._timeout, retries=self._retries)
