from datetime import datetime

from sqlalchemy import DateTime, Index, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, IdMixin, TenantMixin, TimestampMixin, tenant_parent_key


class Customer(Base, IdMixin, TenantMixin, TimestampMixin):
    __tablename__ = "customers"
    __table_args__ = (
        tenant_parent_key(),
        UniqueConstraint("organization_id", "customer_number"),
        Index("ix_customers_org_company", "organization_id", "company_name"),
    )

    customer_number: Mapped[str] = mapped_column(String(40))
    company_name: Mapped[str] = mapped_column(String(200))
    contact_person: Mapped[str] = mapped_column(String(200), default="")
    email: Mapped[str] = mapped_column(String(320), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    billing_address: Mapped[str] = mapped_column(Text, default="")
    # Kept apart from the address because it is one of the identity verification factors.
    billing_postal_code: Mapped[str] = mapped_column(String(20), default="")

    call_consent: Mapped[bool] = mapped_column(default=True)
    recording_consent: Mapped[bool] = mapped_column(default=False)
    do_not_contact: Mapped[bool] = mapped_column(default=False)
    do_not_contact_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    do_not_contact_reason: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
