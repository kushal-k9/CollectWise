import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import (
    Base,
    IdMixin,
    Money,
    TenantMixin,
    TimestampMixin,
    enum_type,
    tenant_fk,
    tenant_parent_key,
)
from app.models.customer import Customer
from app.models.enums import CollectionStatus, InvoiceStatus, PaymentMethod

# Statuses in which an invoice is still owed and can become overdue.
OPEN_STATUSES = (InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE)
# Statuses that count toward money the business is waiting for.
RECEIVABLE_STATUSES = (*OPEN_STATUSES, InvoiceStatus.DISPUTED)


class Invoice(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "invoices"
    __table_args__ = (
        tenant_parent_key(),
        tenant_fk("customer_id", "customers"),
        UniqueConstraint("organization_id", "invoice_number"),
        CheckConstraint("amount > 0", name="amount_positive"),
        CheckConstraint(
            "outstanding_balance >= 0 AND outstanding_balance <= amount", name="balance_in_range"
        ),
        CheckConstraint("due_date >= issue_date", name="due_after_issue"),
        Index("ix_invoices_org_status_due", "organization_id", "status", "due_date"),
        Index("ix_invoices_org_customer", "organization_id", "customer_id"),
    )

    customer_id: Mapped[uuid.UUID] = mapped_column()
    invoice_number: Mapped[str] = mapped_column(String(60))
    amount: Mapped[Money]
    outstanding_balance: Mapped[Money]
    currency: Mapped[str] = mapped_column(String(3))
    issue_date: Mapped[date] = mapped_column(Date)
    due_date: Mapped[date] = mapped_column(Date)
    # Financial state. Changed by people (payments, dispute resolution) and the overdue sweep.
    status: Mapped[InvoiceStatus] = mapped_column(enum_type(InvoiceStatus), default=InvoiceStatus.DRAFT)
    # Where the collection effort stands. This is the only state the AI agent's tools write.
    collection_status: Mapped[CollectionStatus] = mapped_column(
        enum_type(CollectionStatus), default=CollectionStatus.NONE
    )
    description: Mapped[str] = mapped_column(Text, default="")
    po_number: Mapped[str] = mapped_column(String(60), default="")

    customer: Mapped[Customer] = relationship(lazy="joined", innerjoin=True, viewonly=True)

    def is_past_due(self, today: date) -> bool:
        return self.due_date < today and self.outstanding_balance > Decimal("0")


class Payment(Base, IdMixin, TenantMixin, TimestampMixin):
    """Verified money received. Only ever created by an authorised person."""

    __tablename__ = "payments"
    __table_args__ = (
        tenant_fk("invoice_id", "invoices"),
        CheckConstraint("amount > 0", name="amount_positive"),
        Index("ix_payments_org_received", "organization_id", "received_date"),
    )

    invoice_id: Mapped[uuid.UUID] = mapped_column(index=True)
    amount: Mapped[Money]
    received_date: Mapped[date] = mapped_column(Date)
    method: Mapped[PaymentMethod] = mapped_column(enum_type(PaymentMethod))
    reference: Mapped[str] = mapped_column(String(120), default="")
    recorded_by_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
