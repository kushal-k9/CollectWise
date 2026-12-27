"""One browser voice call over a WebSocket: audio in, transcript, agent reply, audio out."""

import json
import time
import uuid
from typing import Any

import structlog
from fastapi import WebSocket

from app.agents.orchestrator import Orchestrator, TurnResult
from app.core.rate_limit import hit
from app.core.scope import Scope
from app.models import Conversation
from app.models.enums import MessageRole
from app.repositories.conversations import ConversationRepository
from app.services.conversations import ConversationService
from app.tools.registry import ToolOutcome
from app.voice.providers.base import ProviderError
from app.voice.providers.factory import Providers

log = structlog.get_logger()

MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_TEXT_CHARS = 2000
TURNS_PER_MINUTE = 30
GREETING_TURN = "greeting"
INAUDIBLE = "[inaudible]"


class VoiceSession:
    def __init__(self, websocket: WebSocket, scope: Scope, conversation: Conversation, providers: Providers):
        self.ws = websocket
        self.scope = scope
        self.conversation = conversation
        self.providers = providers
        self.service = ConversationService(scope)
        self.orchestrator = Orchestrator(scope, conversation, providers.llm)
        self.log = log.bind(conversation_id=str(conversation.id), organization_id=str(scope.organization_id))

    async def run(self) -> None:
        await self._open()
        while True:
            message = await self.ws.receive()
            if message["type"] == "websocket.disconnect":
                # The call stays active; the client can reconnect, and stale calls are closed by a worker.
                self.log.info("voice_disconnected")
                return
            if message.get("text") is None:
                await self._error(
                    "unexpected_audio", "Audio arrived without a turn header.", recoverable=True
                )
                continue
            try:
                data = json.loads(message["text"])
                kind = data.get("type")
            except (json.JSONDecodeError, AttributeError):
                await self._error("bad_message", "The message could not be read.", recoverable=True)
                continue

            if kind == "stop":
                await self._end()
                return
            try:
                if kind == "audio":
                    await self._audio_turn(data)
                elif kind == "text":
                    await self._text_turn(data)
                else:
                    await self._error("bad_message", "Unknown message type.", recoverable=True)
            except Exception as exc:
                # Anything unexpected ends this turn, not the call.
                self.log.error("voice_turn_failed", exc_info=exc)
                await self._recover()
                await self._error(
                    "turn_failed", "Something went wrong with that turn. Please try again.", recoverable=True
                )
                await self._state("listening")

    async def _open(self) -> None:
        existing = await self.service.messages.find_turn(
            self.conversation.id, GREETING_TURN, MessageRole.ASSISTANT
        )
        if existing:
            await self._state("listening")
            return
        text = await self.orchestrator.greeting()
        await self._send({"type": "agent_text", "turn_id": GREETING_TURN, "text": text})
        await self._state("speaking")
        audio_ok, tts_ms = await self._speak(GREETING_TURN, text)
        await self.service.add_message(
            self.conversation,
            GREETING_TURN,
            MessageRole.ASSISTANT,
            text,
            tts_latency_ms=tts_ms,
            audio_available=audio_ok,
        )
        await self.scope.session.commit()
        await self._state("listening")

    async def _audio_turn(self, header: dict[str, Any]) -> None:
        turn_id = self._turn_id(header)
        frame = await self.ws.receive()
        audio = frame.get("bytes")
        if frame["type"] == "websocket.disconnect" or audio is None:
            await self._error("audio_missing", "The recording did not arrive.", recoverable=True)
            return
        if not turn_id or await self._already_answered(turn_id) or not await self._within_limit():
            return
        if len(audio) > MAX_AUDIO_BYTES:
            await self._error(
                "audio_too_large",
                "That recording is too long. Please keep each turn short.",
                recoverable=True,
            )
            return

        started = time.perf_counter()
        await self._state("transcribing")
        try:
            transcription = await self.providers.stt.transcribe(
                audio, str(header.get("mime_type") or "audio/webm")
            )
        except ProviderError as exc:
            self.log.warning("stt_failed", error=str(exc))
            await self._error(
                "stt_failed", f"Speech recognition is unavailable ({exc.message}).", recoverable=True
            )
            await self._state("listening")
            return
        stt_ms = int((time.perf_counter() - started) * 1000)

        text = "" if transcription.likely_silence else transcription.text
        if len(text.strip()) < 2:
            await self._send({"type": "transcript", "turn_id": turn_id, "text": INAUDIBLE})
            await self.service.add_message(
                self.conversation, turn_id, MessageRole.CUSTOMER, INAUDIBLE, stt_latency_ms=stt_ms
            )
            await self._reply(turn_id, await self.orchestrator.handle_unclear(), stt_ms, started)
            return
        await self._converse(turn_id, text, stt_ms, started)

    async def _text_turn(self, data: dict[str, Any]) -> None:
        turn_id = self._turn_id(data)
        text = str(data.get("text") or "").strip()
        if not turn_id or await self._already_answered(turn_id) or not await self._within_limit():
            return
        if not text or len(text) > MAX_TEXT_CHARS:
            await self._error("bad_text", "The message is empty or too long.", recoverable=True)
            return
        await self._converse(turn_id, text, None, time.perf_counter())

    async def _converse(self, turn_id: str, text: str, stt_ms: int | None, started: float) -> None:
        await self._send({"type": "transcript", "turn_id": turn_id, "text": text})
        await self.service.add_message(
            self.conversation, turn_id, MessageRole.CUSTOMER, text, stt_latency_ms=stt_ms
        )
        await self.scope.session.commit()
        await self._state("thinking")
        result = await self.orchestrator.handle_turn(turn_id, text, on_tool=self._tool_event)
        await self._reply(turn_id, result, stt_ms, started)

    async def _reply(self, turn_id: str, result: TurnResult, stt_ms: int | None, started: float) -> None:
        await self._send({"type": "agent_text", "turn_id": turn_id, "text": result.text})
        if result.failed:
            await self._error(
                "llm_failed",
                "The language model is unavailable. The team has been notified.",
                recoverable=False,
            )
        await self._state("speaking")
        audio_ok, tts_ms = await self._speak(turn_id, result.text)
        total_ms = int((time.perf_counter() - started) * 1000)
        await self.service.add_message(
            self.conversation,
            turn_id,
            MessageRole.ASSISTANT,
            result.text,
            stt_latency_ms=stt_ms,
            llm_latency_ms=result.llm_ms or None,
            tool_latency_ms=result.tool_ms if result.tools else None,
            tts_latency_ms=tts_ms,
            total_latency_ms=total_ms,
            audio_available=audio_ok,
        )
        await self.scope.session.commit()
        await self._send(
            {
                "type": "metrics",
                "turn_id": turn_id,
                "stt_ms": stt_ms,
                "llm_ms": result.llm_ms,
                "tool_ms": result.tool_ms,
                "tts_ms": tts_ms,
                "total_ms": total_ms,
            }
        )
        await self._state("listening")

    async def _speak(self, turn_id: str, text: str) -> tuple[bool, int | None]:
        """Synthesises and sends audio. A failure here never fails the turn: the text already went out."""
        started = time.perf_counter()
        try:
            audio = await self.providers.tts.synthesize(text)
        except ProviderError as exc:
            self.log.warning("tts_failed", error=str(exc))
            await self._send({"type": "audio_unavailable", "turn_id": turn_id, "reason": exc.message})
            return False, None
        await self._send({"type": "audio", "turn_id": turn_id, "mime_type": audio.mime_type})
        await self.ws.send_bytes(audio.data)
        return True, int((time.perf_counter() - started) * 1000)

    async def _end(self) -> None:
        conversation = await self.service.end(self.conversation, self.providers.llm)
        await self._state("ended")
        await self._send(
            {
                "type": "ended",
                "outcome": conversation.outcome.value if conversation.outcome else None,
                "summary": conversation.summary,
            }
        )

    async def _already_answered(self, turn_id: str) -> bool:
        """A turn resent after a dropped connection gets its original answer, not a second run."""
        answered = await self.service.messages.find_turn(self.conversation.id, turn_id, MessageRole.ASSISTANT)
        if not answered:
            return False
        await self._send({"type": "agent_text", "turn_id": turn_id, "text": answered.content})
        await self._state("listening")
        return True

    async def _within_limit(self) -> bool:
        if await hit(f"rl:voice:{self.conversation.id}", TURNS_PER_MINUTE, 60):
            return True
        await self._error(
            "rate_limited", "Too many turns in a short time. Please wait a moment.", recoverable=True
        )
        return False

    def _turn_id(self, data: dict[str, Any]) -> str | None:
        turn_id = str(data.get("turn_id") or "")
        if 1 <= len(turn_id) <= 64 and turn_id not in (GREETING_TURN, "finalize"):
            return turn_id
        return uuid.uuid4().hex

    async def _recover(self) -> None:
        session = self.scope.session
        # Read the ids first: a rollback expires every loaded object.
        organization_id, conversation_id = self.scope.organization_id, self.conversation.id
        await session.rollback()
        await session.refresh(self.scope.organization)
        await ConversationRepository(session, organization_id).get(conversation_id)
        self.orchestrator.memory.reload()

    async def _tool_event(self, outcome: ToolOutcome) -> None:
        # Name and status only. Arguments and results can hold account details and stay on the server.
        await self._send({"type": "tool", "name": outcome.name, "status": outcome.status.value})

    async def _state(self, value: str) -> None:
        await self._send({"type": "state", "value": value})

    async def _error(self, code: str, message: str, *, recoverable: bool) -> None:
        await self._send({"type": "error", "code": code, "message": message, "recoverable": recoverable})

    async def _send(self, payload: dict[str, Any]) -> None:
        await self.ws.send_text(json.dumps(payload))
