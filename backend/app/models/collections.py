import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, IdMixin, Money, TenantMixin, TimestampMixin, enum_type, tenant_fk
from app.models.customer import Customer
from app.models.enums import (
    DisputeCategory,
    DisputeStatus,
    FollowUpStatus,
    InvoiceStatus,
    PromiseStatus,
    RecordSource,
)
from app.models.invoice import Invoice
from app.models.organization import User


class PaymentPromise(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "payment_promises"
    __table_args__ = (
        tenant_fk("invoice_id", "invoices"),
        tenant_fk("customer_id", "customers"),
        # One live promise per invoice; a new one has to supersede the old one explicitly.
        Index(
            "uq_payment_promises_open_invoice",
            "invoice_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
    )

    invoice_id: Mapped[uuid.UUID] = mapped_column(index=True)
    customer_id: Mapped[uuid.UUID] = mapped_column()
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("conversations.id"))
    promised_amount: Mapped[Money]
    promised_date: Mapped[date] = mapped_column(Date)
    status: Mapped[PromiseStatus] = mapped_column(enum_type(PromiseStatus), default=PromiseStatus.OPEN)
    source: Mapped[RecordSource] = mapped_column(enum_type(RecordSource))

    invoice: Mapped[Invoice] = relationship(lazy="joined", innerjoin=True, viewonly=True)
    follow_ups: Mapped[list["FollowUp"]] = relationship(lazy="selectin", viewonly=True)


class InvoiceDispute(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "invoice_disputes"
    __table_args__ = (
        tenant_fk("invoice_id", "invoices"),
        tenant_fk("customer_id", "customers"),
        Index("ix_invoice_disputes_org_status", "organization_id", "status"),
    )

    invoice_id: Mapped[uuid.UUID] = mapped_column(index=True)
    customer_id: Mapped[uuid.UUID] = mapped_column()
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("conversations.id"))
    category: Mapped[DisputeCategory] = mapped_column(enum_type(DisputeCategory))
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[DisputeStatus] = mapped_column(enum_type(DisputeStatus), default=DisputeStatus.OPEN)
    source: Mapped[RecordSource] = mapped_column(enum_type(RecordSource))
    # What the invoice was before it was disputed, so resolution can put it back.
    previous_invoice_status: Mapped[InvoiceStatus] = mapped_column(enum_type(InvoiceStatus))
    assigned_to_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    resolution_note: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by_user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))

    invoice: Mapped[Invoice] = relationship(lazy="joined", innerjoin=True, viewonly=True)
    assigned_to: Mapped[User | None] = relationship(
        lazy="joined", viewonly=True, foreign_keys=[assigned_to_user_id]
    )


class FollowUp(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "follow_ups"
    __table_args__ = (
        tenant_fk("invoice_id", "invoices"),
        tenant_fk("customer_id", "customers"),
        Index("ix_follow_ups_org_status_when", "organization_id", "status", "scheduled_for"),
    )

    invoice_id: Mapped[uuid.UUID] = mapped_column(index=True)
    customer_id: Mapped[uuid.UUID] = mapped_column()
    payment_promise_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("payment_promises.id"))
    conversation_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("conversations.id"))
    scheduled_for: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[FollowUpStatus] = mapped_column(
        enum_type(FollowUpStatus), default=FollowUpStatus.SCHEDULED
    )
    created_by: Mapped[RecordSource] = mapped_column(enum_type(RecordSource))

    invoice: Mapped[Invoice] = relationship(lazy="joined", innerjoin=True, viewonly=True)


__all__ = ["PaymentPromise", "InvoiceDispute", "FollowUp", "Customer"]
