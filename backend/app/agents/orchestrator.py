"""Runs the conversation: one LLM loop per customer turn, with tools executed in between."""

import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

import structlog
from sqlalchemy import func, select

from app.agents.prompts import (
    FINALIZE_INSTRUCTION,
    build_greeting,
    build_state_message,
    build_system_message,
)
from app.agents.state import MAX_UNCLEAR_TURNS, ConversationMemory
from app.core.scope import Scope
from app.models import Conversation, FollowUp, InvoiceDispute, PaymentPromise
from app.models.enums import CallOutcome, HandoffCategory
from app.repositories.collections import HandoffRepository
from app.services.handoffs import HandoffService
from app.tools.handlers import REGISTRY
from app.tools.registry import ToolContext, ToolExecutor, ToolOutcome
from app.voice.providers.base import LLMProvider, ProviderError

log = structlog.get_logger()

# If the model has not produced something to say after this many rounds, it is stuck.
MAX_TOOL_ROUNDS = 6

REPLY_TECHNICAL = (
    "I'm sorry, I'm having a technical problem on my side. "
    "I'll ask a member of our finance team to contact you. Thank you for your patience."
)
REPLY_STUCK = (
    "I'm sorry, I'm not able to help with that myself. I'll ask a member of our finance team to contact you."
)
REPLY_UNCLEAR = "I'm sorry, I didn't catch that. Could you say it again?"
REPLY_UNCLEAR_HANDOFF = "I'm sorry, I'm still having trouble hearing you. I'll ask a member of our finance team to contact you instead."
INAUDIBLE_MARKER = "(The customer's reply could not be understood.)"

# Outcomes that claim a record exists. They are only accepted when it does.
_RECORD_BACKED = {
    CallOutcome.PAYMENT_PROMISED: PaymentPromise,
    CallOutcome.DISPUTE_RAISED: InvoiceDispute,
    CallOutcome.FOLLOW_UP_SCHEDULED: FollowUp,
}

ToolListener = Callable[[ToolOutcome], Awaitable[None]]


@dataclass
class TurnResult:
    text: str
    llm_ms: int = 0
    tool_ms: int = 0
    tools: list[ToolOutcome] = field(default_factory=list)
    failed: bool = False


class Orchestrator:
    def __init__(self, scope: Scope, conversation: Conversation, llm: LLMProvider):
        self.scope = scope
        self.session = scope.session
        self.conversation = conversation
        self.llm = llm
        self.memory = ConversationMemory(conversation)

    async def greeting(self) -> str:
        """The opening line. Fixed text, because the AI disclosure must not depend on sampling."""
        text = build_greeting(self.scope.organization, self.conversation)
        if not self.memory.messages:
            self.memory.messages.append({"role": "assistant", "content": text})
            self.memory.save()
            await self.session.commit()
        return text

    async def handle_turn(
        self, turn_id: str, customer_text: str, on_tool: ToolListener | None = None
    ) -> TurnResult:
        memory = self.memory
        memory.state.unclear_turns = 0
        memory.messages.append({"role": "user", "content": customer_text})
        executor = ToolExecutor(REGISTRY, ToolContext(self.scope, memory, turn_id))
        result = TurnResult(text="")

        try:
            for _ in range(MAX_TOOL_ROUNDS):
                started = time.perf_counter()
                completion = await self.llm.complete(self._messages(), REGISTRY.specs())
                result.llm_ms += int((time.perf_counter() - started) * 1000)

                if completion.tool_calls:
                    memory.messages.append(
                        {
                            "role": "assistant",
                            "content": completion.text or "",
                            "tool_calls": [
                                {
                                    "id": c.id,
                                    "type": "function",
                                    "function": {"name": c.name, "arguments": c.arguments},
                                }
                                for c in completion.tool_calls
                            ],
                        }
                    )
                    for call in completion.tool_calls:
                        outcome = await executor.execute(call.name, call.arguments)
                        result.tool_ms += outcome.latency_ms
                        result.tools.append(outcome)
                        memory.messages.append(
                            {"role": "tool", "tool_call_id": call.id, "content": outcome.as_message_content()}
                        )
                        if on_tool:
                            await on_tool(outcome)
                    continue

                reply = _speakable(completion.text)
                if reply:
                    result.text = reply
                    break
            else:
                log.warning("agent_stuck", conversation_id=str(self.conversation.id), turn_id=turn_id)
                result.text = REPLY_STUCK
                await self._handoff(
                    HandoffCategory.LOW_CONFIDENCE, "The assistant could not complete the customer's request."
                )
        except ProviderError as exc:
            log.error(
                "llm_failed", conversation_id=str(self.conversation.id), turn_id=turn_id, error=str(exc)
            )
            result.text = REPLY_TECHNICAL
            result.failed = True
            self.conversation.error = f"Language model failure: {exc}"
            await self._handoff(
                HandoffCategory.TECHNICAL_FAILURE, "The assistant had a technical failure during the call."
            )

        memory.messages.append({"role": "assistant", "content": result.text})
        memory.save()
        await self.session.commit()
        return result

    async def handle_unclear(self) -> TurnResult:
        """Called when speech recognition produced nothing usable."""
        memory = self.memory
        memory.state.unclear_turns += 1
        if memory.state.unclear_turns >= MAX_UNCLEAR_TURNS:
            text = REPLY_UNCLEAR_HANDOFF
            await self._handoff(
                HandoffCategory.LOW_CONFIDENCE, "The customer could not be understood after several attempts."
            )
        else:
            text = REPLY_UNCLEAR
        memory.messages.append({"role": "user", "content": INAUDIBLE_MARKER})
        memory.messages.append({"role": "assistant", "content": text})
        memory.save()
        await self.session.commit()
        return TurnResult(text=text)

    async def finalize(self, *, had_customer_turns: bool) -> None:
        """Settles the outcome and summary at the end of a call. Does not commit the ended state itself."""
        conversation = self.conversation
        derived = await self._derive_outcome()

        if had_customer_turns:
            executor = ToolExecutor(REGISTRY, ToolContext(self.scope, self.memory, "finalize"))
            messages = [*self._messages(), {"role": "user", "content": FINALIZE_INSTRUCTION}]
            try:
                completion = await self.llm.complete(
                    messages, REGISTRY.specs(only="record_call_outcome"), force_tool="record_call_outcome"
                )
                for call in completion.tool_calls[:1]:
                    await executor.execute(call.name, call.arguments)
            except ProviderError as exc:
                log.error("summary_failed", conversation_id=str(conversation.id), error=str(exc))
                conversation.error = conversation.error or f"Summary could not be generated: {exc}"

        claimed = conversation.outcome
        if claimed is None or not await self._outcome_is_supported(claimed, derived):
            conversation.outcome = derived

        handoff = await HandoffRepository(self.session, self.scope.organization_id).for_conversation(
            conversation.id
        )
        if handoff and not handoff.summary:
            handoff.summary = conversation.summary
        self.memory.save()

    async def _outcome_is_supported(self, claimed: CallOutcome, derived: CallOutcome) -> bool:
        """The model's label is kept only when the records agree with it."""
        if derived in (CallOutcome.HANDED_OFF, CallOutcome.DO_NOT_CONTACT, CallOutcome.VERIFICATION_FAILED):
            return claimed == derived
        if claimed in _RECORD_BACKED:
            return await self._count(_RECORD_BACKED[claimed]) > 0
        if claimed in (CallOutcome.HANDED_OFF, CallOutcome.DO_NOT_CONTACT, CallOutcome.VERIFICATION_FAILED):
            return False
        return True

    async def _derive_outcome(self) -> CallOutcome:
        state = self.memory.state
        if state.opt_out_recorded:
            return CallOutcome.DO_NOT_CONTACT
        if state.verification_locked:
            return CallOutcome.VERIFICATION_FAILED
        if state.handoff_requested or self.conversation.handoff_requested:
            return CallOutcome.HANDED_OFF
        for outcome, model in _RECORD_BACKED.items():
            if await self._count(model) > 0:
                return outcome
        return CallOutcome.NO_COMMITMENT

    async def _count(self, model) -> int:
        stmt = select(func.count()).where(
            model.organization_id == self.scope.organization_id, model.conversation_id == self.conversation.id
        )
        return (await self.session.execute(stmt)).scalar_one()

    async def _handoff(self, category: HandoffCategory, reason: str) -> None:
        await HandoffService(self.scope).create(self.conversation, reason, category)
        self.memory.state.handoff_requested = True

    def _messages(self) -> list[dict]:
        system = build_system_message(self.scope.organization, self.conversation, self.scope.today)
        state = build_state_message(self.memory.state)
        return [
            {"role": "system", "content": system},
            *self.memory.window(),
            {"role": "system", "content": state},
        ]


# Characters the model sometimes emits that a speech synthesiser reads badly or not at all.
_INVISIBLE = dict.fromkeys(map(ord, "\u200b\u200c\u200d\u2060\ufeff"))
_PLAIN = str.maketrans(
    {
        "\u2011": "-",
        "\u2010": "-",
        "\u2013": "-",
        "\u2014": ", ",
        "\u2019": "'",
        "\u2018": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u00a0": " ",
        "\u202f": " ",
    }
)
_SENTENCE_END = re.compile(r"[.!?][\"')]?(?=\s|$)")


def _speakable(text: str | None) -> str:
    """Prepares a model reply for a speech synthesiser: plain punctuation, no markup, whole sentences."""
    if not text:
        return ""
    cleaned = text.translate(_INVISIBLE).translate(_PLAIN)
    cleaned = " ".join(cleaned.replace("**", "").replace("*", "").replace("`", "").replace("#", "").split())
    # A reply that trails off mid-sentence (the model occasionally degenerates) is cut back to its last full one.
    if cleaned and cleaned[-1] not in ".!?\"')":
        ends = [m.end() for m in _SENTENCE_END.finditer(cleaned)]
        if ends:
            cleaned = cleaned[: ends[-1]]
    return cleaned
