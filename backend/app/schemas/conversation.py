import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from app.models.enums import (
    CallChannel,
    CallDirection,
    CallOutcome,
    ConversationStatus,
    MessageRole,
    ToolStatus,
)
from app.schemas.common import ORMModel


class ConversationCreate(BaseModel):
    customer_id: uuid.UUID
    invoice_id: uuid.UUID | None = None
    # Managers and admins may place a call outside the configured calling hours.
    override_calling_hours: bool = False


class MessageOut(ORMModel):
    id: uuid.UUID
    turn_id: str
    sequence: int
    role: MessageRole
    content: str
    stt_latency_ms: int | None
    llm_latency_ms: int | None
    tool_latency_ms: int | None
    tts_latency_ms: int | None
    total_latency_ms: int | None
    audio_available: bool | None
    created_at: datetime


class ToolExecutionOut(ORMModel):
    id: uuid.UUID
    turn_id: str
    tool_name: str
    arguments: dict[str, Any]
    result: dict[str, Any]
    status: ToolStatus
    error_code: str | None
    latency_ms: int
    created_at: datetime


class ConversationOut(ORMModel):
    id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str
    invoice_id: uuid.UUID | None
    invoice_number: str | None
    direction: CallDirection
    channel: CallChannel
    status: ConversationStatus
    started_at: datetime
    ended_at: datetime | None
    duration_seconds: int | None
    identity_verified: bool
    outcome: CallOutcome | None
    summary: str | None
    handoff_requested: bool
    error: str | None


class ConversationDetail(ConversationOut):
    messages: list[MessageOut]
    tool_executions: list[ToolExecutionOut]


class ProviderInfo(BaseModel):
    llm: str
    stt: str
    tts: str


class ConversationStarted(BaseModel):
    conversation: ConversationOut
    ticket: str
    providers: ProviderInfo
