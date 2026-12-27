from dataclasses import dataclass
from functools import lru_cache

from app.core.config import get_settings
from app.voice.providers.base import LLMProvider, STTProvider, TTSProvider
from app.voice.providers.groq_llm import GroqLLM
from app.voice.providers.groq_stt import GroqWhisperSTT
from app.voice.providers.kokoro_tts import KokoroTTS
from app.voice.providers.mock import MockLLM, MockSTT, MockTTS


@dataclass(frozen=True)
class Providers:
    llm: LLMProvider
    stt: STTProvider
    tts: TTSProvider


def _use_real(choice: str, real: str, configured: bool) -> bool:
    if choice == "mock":
        return False
    if choice == "auto":
        return configured
    if choice != real:
        raise ValueError(
            f"Provider '{choice}' is not available for this stage; expected '{real}', 'mock' or 'auto'."
        )
    if not configured:
        raise ValueError(f"Provider '{real}' was selected but its configuration is missing.")
    return True


@lru_cache
def get_providers() -> Providers:
    settings = get_settings()
    has_groq = bool(settings.groq_api_key)
    has_kokoro = bool(settings.kokoro_base_url)
    return Providers(
        llm=GroqLLM(settings) if _use_real(settings.llm_provider, "groq", has_groq) else MockLLM(),
        stt=GroqWhisperSTT(settings) if _use_real(settings.stt_provider, "groq", has_groq) else MockSTT(),
        tts=KokoroTTS(settings) if _use_real(settings.tts_provider, "kokoro", has_kokoro) else MockTTS(),
    )
