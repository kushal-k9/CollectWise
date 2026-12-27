import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import (
    Base,
    IdMixin,
    TenantMixin,
    TimestampMixin,
    enum_type,
    tenant_fk,
    tenant_parent_key,
    utcnow,
)
from app.models.customer import Customer
from app.models.enums import (
    CallChannel,
    CallDirection,
    CallOutcome,
    ConversationStatus,
    HandoffCategory,
    HandoffStatus,
    MessageRole,
    ToolStatus,
)
from app.models.invoice import Invoice
from app.models.organization import User


class Conversation(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "conversations"
    __table_args__ = (
        tenant_parent_key(),
        tenant_fk("customer_id", "customers"),
        tenant_fk("invoice_id", "invoices"),
        Index("ix_conversations_org_started", "organization_id", "started_at"),
    )

    customer_id: Mapped[uuid.UUID] = mapped_column(index=True)
    invoice_id: Mapped[uuid.UUID | None] = mapped_column()
    started_by_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    direction: Mapped[CallDirection] = mapped_column(enum_type(CallDirection), default=CallDirection.OUTBOUND)
    channel: Mapped[CallChannel] = mapped_column(enum_type(CallChannel), default=CallChannel.BROWSER)
    status: Mapped[ConversationStatus] = mapped_column(
        enum_type(ConversationStatus), default=ConversationStatus.ACTIVE
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    identity_verified: Mapped[bool] = mapped_column(default=False)
    outcome: Mapped[CallOutcome | None] = mapped_column(enum_type(CallOutcome))
    summary: Mapped[str | None] = mapped_column(Text)
    handoff_requested: Mapped[bool] = mapped_column(default=False)
    # Agent working state (verification attempts, pending confirmation). See agents/state.py.
    state: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    error: Mapped[str | None] = mapped_column(Text)

    customer: Mapped[Customer] = relationship(lazy="joined", innerjoin=True, viewonly=True)
    invoice: Mapped[Invoice | None] = relationship(lazy="joined", viewonly=True)


class ConversationMessage(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "conversation_messages"
    __table_args__ = (
        tenant_fk("conversation_id", "conversations"),
        # A turn that is resent after a dropped connection must not be stored twice.
        UniqueConstraint("conversation_id", "turn_id", "role"),
        Index("ix_conversation_messages_conv_seq", "conversation_id", "sequence"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column()
    turn_id: Mapped[str] = mapped_column(String(64))
    sequence: Mapped[int] = mapped_column()
    role: Mapped[MessageRole] = mapped_column(enum_type(MessageRole))
    content: Mapped[str] = mapped_column(Text)
    stt_latency_ms: Mapped[int | None] = mapped_column()
    llm_latency_ms: Mapped[int | None] = mapped_column()
    tool_latency_ms: Mapped[int | None] = mapped_column()
    tts_latency_ms: Mapped[int | None] = mapped_column()
    total_latency_ms: Mapped[int | None] = mapped_column()
    audio_available: Mapped[bool | None] = mapped_column()


class ToolExecution(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "tool_executions"
    __table_args__ = (
        tenant_fk("conversation_id", "conversations"),
        Index("ix_tool_executions_conv", "conversation_id", "created_at"),
        Index("ix_tool_executions_idem", "conversation_id", "idempotency_key"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column()
    turn_id: Mapped[str] = mapped_column(String(64), default="")
    tool_name: Mapped[str] = mapped_column(String(80))
    arguments: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    result: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    status: Mapped[ToolStatus] = mapped_column(enum_type(ToolStatus))
    error_code: Mapped[str | None] = mapped_column(String(80))
    latency_ms: Mapped[int] = mapped_column(default=0)
    idempotency_key: Mapped[str] = mapped_column(String(64))


class HumanHandoff(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "human_handoffs"
    __table_args__ = (
        tenant_fk("conversation_id", "conversations"),
        tenant_fk("customer_id", "customers"),
        tenant_fk("invoice_id", "invoices"),
        Index("ix_human_handoffs_org_status", "organization_id", "status", "created_at"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column()
    customer_id: Mapped[uuid.UUID] = mapped_column()
    invoice_id: Mapped[uuid.UUID | None] = mapped_column()
    reason: Mapped[str] = mapped_column(Text)
    category: Mapped[HandoffCategory] = mapped_column(enum_type(HandoffCategory))
    summary: Mapped[str | None] = mapped_column(Text)
    status: Mapped[HandoffStatus] = mapped_column(enum_type(HandoffStatus), default=HandoffStatus.OPEN)
    claimed_by_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolution_note: Mapped[str | None] = mapped_column(Text)

    customer: Mapped[Customer] = relationship(lazy="joined", innerjoin=True, viewonly=True)
    invoice: Mapped[Invoice | None] = relationship(lazy="joined", viewonly=True)
    claimed_by: Mapped[User | None] = relationship(lazy="joined", viewonly=True)


class AuditLog(Base, IdMixin, TenantMixin):
    """Append-only record of who changed what. Never updated or deleted by the application."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_org_created", "organization_id", "created_at"),
        Index("ix_audit_logs_entity", "entity_type", "entity_id"),
    )

    actor_type: Mapped[str] = mapped_column(String(20))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("conversations.id"))
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    summary: Mapped[str] = mapped_column(Text, default="")
    changes: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    ip_address: Mapped[str | None] = mapped_column(INET)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
