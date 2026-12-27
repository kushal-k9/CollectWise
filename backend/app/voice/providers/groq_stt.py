import groq

from app.core.config import Settings
from app.voice.providers.base import Transcription, call_with_retries
from app.voice.providers.groq_client import get_groq_client, translate_error

_EXTENSIONS = {
    "audio/webm": "webm",
    "audio/mp4": "mp4",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/ogg": "ogg",
    "audio/flac": "flac",
}
# Whisper tends to produce a stock phrase for silence; its own no-speech score catches most of those.
_NO_SPEECH_THRESHOLD = 0.6


class GroqWhisperSTT:
    def __init__(self, settings: Settings):
        self.name = f"groq:{settings.groq_stt_model}"
        self._model = settings.groq_stt_model
        self._timeout = settings.stt_timeout_seconds
        self._retries = settings.provider_max_retries

    async def transcribe(self, audio: bytes, mime_type: str) -> Transcription:
        base_type = mime_type.split(";")[0].strip().lower()
        filename = f"turn.{_EXTENSIONS.get(base_type, 'webm')}"

        async def call() -> Transcription:
            try:
                response = await get_groq_client().audio.transcriptions.create(
                    file=(filename, audio, base_type),
                    model=self._model,
                    response_format="verbose_json",
                    temperature=0.0,
                )
            except groq.APIError as exc:
                raise translate_error("groq-stt", exc) from exc
            segments = getattr(response, "segments", None) or []
            scores = [
                s.get("no_speech_prob") if isinstance(s, dict) else getattr(s, "no_speech_prob", None)
                for s in segments
            ]
            scores = [s for s in scores if s is not None]
            silent = bool(scores) and min(scores) > _NO_SPEECH_THRESHOLD
            return Transcription(
                text=(response.text or "").strip(),
                language=getattr(response, "language", None),
                likely_silence=silent,
            )

        return await call_with_retries(
            call, provider="groq-stt", timeout=self._timeout, retries=self._retries
        )
