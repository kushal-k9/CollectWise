from datetime import date
from decimal import Decimal
from typing import Any

from pydantic import BaseModel

from app.models import Conversation

MAX_VERIFICATION_ATTEMPTS = 3
MAX_UNCLEAR_TURNS = 3
# Enough for any realistic call; older messages are dropped from what the model sees.
MAX_LLM_MESSAGES = 60


class PendingPromise(BaseModel):
    """A promise the agent has read back and is waiting for the customer to confirm."""

    invoice_number: str
    promised_date: date
    promised_amount: Decimal
    proposed_in_turn: str


class AgentState(BaseModel):
    identity_verified: bool = False
    verification_attempts: int = 0
    pending_promise: PendingPromise | None = None
    handoff_requested: bool = False
    opt_out_recorded: bool = False
    unclear_turns: int = 0

    @property
    def verification_locked(self) -> bool:
        return not self.identity_verified and self.verification_attempts >= MAX_VERIFICATION_ATTEMPTS

    def describe(self) -> str:
        """Plain-language summary placed in the model's context each turn."""
        if self.identity_verified:
            lines = ["Identity: verified."]
        elif self.verification_locked:
            lines = [
                "Identity: verification failed and is locked. Do not ask again; a team member will follow up."
            ]
        else:
            left = MAX_VERIFICATION_ATTEMPTS - self.verification_attempts
            lines = [f"Identity: not verified yet ({left} attempts left). Do not share any invoice details."]
        if self.pending_promise:
            p = self.pending_promise
            lines.append(
                f"Awaiting the customer's confirmation of a promise: {p.promised_amount} on invoice "
                f"{p.invoice_number} by {p.promised_date.isoformat()}."
            )
        if self.handoff_requested:
            lines.append("A human handoff has been requested. Do not record promises or schedule follow-ups.")
        if self.opt_out_recorded:
            lines.append("The customer asked not to be contacted again. Close the call politely.")
        return "\n".join(lines)


class ConversationMemory:
    """The agent's working state and model-facing message history, persisted on the conversation row.

    Keeping both in the database means a dropped socket or a restarted server loses nothing.
    """

    def __init__(self, conversation: Conversation):
        self.conversation = conversation
        self.state = AgentState()
        self.messages: list[dict[str, Any]] = []
        self.reload()

    def reload(self) -> None:
        stored = self.conversation.state or {}
        self.state = AgentState.model_validate(stored.get("agent", {}))
        self.messages = list(stored.get("llm_messages", []))

    def save(self) -> None:
        """Writes into the current transaction. The caller commits."""
        self.conversation.state = {
            "agent": self.state.model_dump(mode="json"),
            "llm_messages": self.messages,
        }
        self.conversation.identity_verified = self.state.identity_verified
        self.conversation.handoff_requested = self.state.handoff_requested

    def window(self) -> list[dict[str, Any]]:
        """Recent history, cut at a customer turn so tool calls are never separated from their results."""
        if len(self.messages) <= MAX_LLM_MESSAGES:
            return self.messages
        recent = self.messages[-MAX_LLM_MESSAGES:]
        for index, message in enumerate(recent):
            if message["role"] == "user":
                return recent[index:]
        return recent
