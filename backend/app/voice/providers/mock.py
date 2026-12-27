"""Stand-ins used when a real provider is not configured.

They do not imitate the real thing: the mock LLM says plainly that no model is
connected, and the mock STT and TTS report themselves unavailable so the UI falls
back to typed input and the browser's own voice. Nothing here invents a transcript,
a decision or an audio clip.
"""

from typing import Any

from app.voice.providers.base import LLMResult, ProviderUnavailable, SynthesizedAudio, Transcription


class MockLLM:
    name = "mock"

    async def complete(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], *, force_tool: str | None = None
    ) -> LLMResult:
        if force_tool:
            raise ProviderUnavailable("mock-llm", "no language model is configured")
        return LLMResult(
            text="No language model is configured, so I cannot hold a real conversation. "
            "Set GROQ_API_KEY on the server to connect one."
        )


class MockSTT:
    name = "mock"

    async def transcribe(self, audio: bytes, mime_type: str) -> Transcription:
        raise ProviderUnavailable(
            "mock-stt", "speech recognition is not configured; type the customer's reply instead"
        )


class MockTTS:
    name = "mock"

    async def synthesize(self, text: str) -> SynthesizedAudio:
        raise ProviderUnavailable("mock-tts", "speech synthesis is not configured")
