"""The voice turn pipeline, with each provider failing in turn."""

import json

from sqlalchemy import select

from app.models import ConversationMessage, HumanHandoff
from app.voice.providers.base import ProviderTimeout, ProviderUnavailable, SynthesizedAudio, Transcription
from app.voice.providers.factory import Providers
from app.voice.session import VoiceSession
from tests.helpers import ScriptedLLM, make_customer, make_invoice, open_call, register, say


class FakeSocket:
    """Stands in for the WebSocket: plays queued client frames, records what the server sends."""

    def __init__(self, *frames):
        self.incoming = list(frames)
        self.sent: list = []

    async def receive(self):
        if not self.incoming:
            return {"type": "websocket.disconnect"}
        frame = self.incoming.pop(0)
        key = "bytes" if isinstance(frame, bytes) else "text"
        return {"type": "websocket.receive", key: frame if isinstance(frame, bytes) else json.dumps(frame)}

    async def send_text(self, data: str):
        self.sent.append(json.loads(data))

    async def send_bytes(self, data: bytes):
        self.sent.append(data)

    def events(self, kind: str) -> list[dict]:
        return [m for m in self.sent if isinstance(m, dict) and m["type"] == kind]


class FixedSTT:
    name = "fixed"

    def __init__(self, *results):
        self.results = list(results)

    async def transcribe(self, audio, mime_type):
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


class WorkingTTS:
    name = "working"

    async def synthesize(self, text):
        return SynthesizedAudio(b"audio-bytes", "audio/mpeg")


class BrokenTTS:
    name = "broken"

    async def synthesize(self, text):
        raise ProviderUnavailable("kokoro", "could not reach the Kokoro service")


def audio(turn_id):
    return [{"type": "audio", "turn_id": turn_id, "mime_type": "audio/webm"}, b"\x1a\x45recording"]


async def _session(client, db, socket, *, llm, stt=None, tts=None):
    org = await register(client)
    customer = await make_customer(client, org)
    await make_invoice(client, org, customer["id"])
    scope, conversation = await open_call(client, db, org, customer["id"])
    providers = Providers(llm=llm, stt=stt or FixedSTT(), tts=tts or WorkingTTS())
    return VoiceSession(socket, scope, conversation, providers), conversation, org


async def _messages(db):
    rows = (
        (await db.execute(select(ConversationMessage).order_by(ConversationMessage.sequence))).scalars().all()
    )
    return [(m.role.value, m.content) for m in rows]


async def test_spoken_turn_runs_the_whole_pipeline(client, db):
    socket = FakeSocket(*audio("t1"))
    stt = FixedSTT(Transcription("Hello, this is Harbor Supply."))
    session, _, _ = await _session(
        client, db, socket, llm=ScriptedLLM(say("Thank you. What is your postal code?")), stt=stt
    )
    await session.run()

    assert socket.events("agent_text")[0]["turn_id"] == "greeting"
    assert socket.events("transcript") == [
        {"type": "transcript", "turn_id": "t1", "text": "Hello, this is Harbor Supply."}
    ]
    assert socket.events("agent_text")[1]["text"] == "Thank you. What is your postal code?"
    assert socket.sent.count(b"audio-bytes") == 2  # greeting and reply
    assert [e["value"] for e in socket.events("state")] == [
        "speaking",
        "listening",
        "transcribing",
        "thinking",
        "speaking",
        "listening",
    ]
    metrics = socket.events("metrics")[0]
    assert metrics["stt_ms"] is not None and metrics["total_ms"] >= metrics["llm_ms"]

    stored = (
        (await db.execute(select(ConversationMessage).where(ConversationMessage.turn_id == "t1")))
        .scalars()
        .all()
    )
    reply = next(m for m in stored if m.role == "assistant")
    assert (
        reply.audio_available is True
        and reply.total_latency_ms is not None
        and reply.tts_latency_ms is not None
    )


async def test_tts_failure_still_delivers_the_text(client, db):
    socket = FakeSocket({"type": "text", "turn_id": "t1", "text": "Hello"})
    session, _, _ = await _session(
        client, db, socket, llm=ScriptedLLM(say("Hello, how can I help?")), tts=BrokenTTS()
    )
    await session.run()

    assert [e["text"] for e in socket.events("agent_text")][-1] == "Hello, how can I help?"
    assert len(socket.events("audio_unavailable")) == 2 and not socket.events("audio")
    assert socket.events("state")[-1]["value"] == "listening"
    stored = (
        (await db.execute(select(ConversationMessage).where(ConversationMessage.turn_id == "t1")))
        .scalars()
        .all()
    )
    assert next(m for m in stored if m.role == "assistant").audio_available is False


async def test_stt_outage_is_reported_and_the_call_continues(client, db):
    socket = FakeSocket(*audio("t1"), {"type": "text", "turn_id": "t2", "text": "Can you hear me?"})
    stt = FixedSTT(ProviderTimeout("groq-stt", "no response within 20s"))
    session, _, _ = await _session(client, db, socket, llm=ScriptedLLM(say("Yes, I can.")), stt=stt)
    await session.run()

    error = socket.events("error")[0]
    assert error["code"] == "stt_failed" and error["recoverable"] is True
    # The failed turn left no transcript; the typed turn afterwards worked.
    assert [m for m in await _messages(db) if m[0] == "customer"] == [("customer", "Can you hear me?")]
    assert socket.events("agent_text")[-1]["text"] == "Yes, I can."


async def test_unintelligible_audio_asks_again_then_hands_off(client, db):
    socket = FakeSocket(*audio("t1"), *audio("t2"), *audio("t3"))
    stt = FixedSTT(Transcription(""), Transcription("Thank you.", likely_silence=True), Transcription(" "))
    session, _, _ = await _session(client, db, socket, llm=ScriptedLLM(), stt=stt)
    await session.run()

    replies = [e["text"] for e in socket.events("agent_text")][1:]
    assert "didn't catch that" in replies[0] and "didn't catch that" in replies[1]
    assert "finance team" in replies[2]
    assert (await db.execute(select(HumanHandoff))).unique().scalar_one().category == "low_confidence"


async def test_llm_outage_tells_the_customer_and_hands_off(client, db):
    socket = FakeSocket({"type": "text", "turn_id": "t1", "text": "Hello"})
    llm = ScriptedLLM(ProviderUnavailable("groq-llm", "HTTP 503"))
    session, conversation, _ = await _session(client, db, socket, llm=llm)
    await session.run()

    assert "technical problem" in socket.events("agent_text")[-1]["text"]
    assert socket.events("error")[0]["code"] == "llm_failed"
    assert (await db.execute(select(HumanHandoff))).unique().scalar_one().category == "technical_failure"


async def test_resent_turn_is_answered_once(client, db):
    turn = {"type": "text", "turn_id": "t1", "text": "Hello"}
    socket = FakeSocket(turn, turn)
    session, _, _ = await _session(client, db, socket, llm=ScriptedLLM(say("Hello there.")))
    await session.run()  # a second model call would make ScriptedLLM fail

    assert [e["text"] for e in socket.events("agent_text")][1:] == ["Hello there.", "Hello there."]
    assert len([m for m in await _messages(db) if m[0] == "customer"]) == 1


async def test_bad_frames_do_not_end_the_call(client, db):
    socket = FakeSocket(
        b"stray-audio",
        {"type": "dance"},
        {"type": "text", "turn_id": "t1", "text": ""},
        {"type": "text", "turn_id": "t2", "text": "Still there?"},
    )
    session, _, _ = await _session(client, db, socket, llm=ScriptedLLM(say("Yes.")))
    await session.run()
    assert [e["code"] for e in socket.events("error")] == ["unexpected_audio", "bad_message", "bad_text"]
    assert socket.events("agent_text")[-1]["text"] == "Yes."


async def test_stop_closes_the_call_with_outcome(client, db):
    socket = FakeSocket({"type": "stop"})
    session, conversation, org = await _session(client, db, socket, llm=ScriptedLLM())
    await session.run()
    ended = socket.events("ended")[0]
    assert ended["outcome"] == "no_commitment"
    detail = (await client.get(f"/conversations/{conversation.id}", headers=org["headers"])).json()
    assert detail["status"] == "abandoned" and detail["ended_at"] is not None
    assert detail["messages"][0]["turn_id"] == "greeting"
