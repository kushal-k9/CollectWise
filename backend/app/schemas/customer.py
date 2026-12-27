import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, EmailStr, Field

from app.schemas.common import ORMModel


class CustomerBase(BaseModel):
    company_name: str = Field(min_length=1, max_length=200)
    contact_person: str = Field(default="", max_length=200)
    email: EmailStr | None = None
    phone: str = Field(default="", max_length=40)
    billing_address: str = Field(default="", max_length=1000)
    billing_postal_code: str = Field(default="", max_length=20)
    call_consent: bool = True
    recording_consent: bool = False


class CustomerCreate(CustomerBase):
    # Generated when left out.
    customer_number: str | None = Field(default=None, max_length=40)


class CustomerUpdate(BaseModel):
    company_name: str | None = Field(default=None, min_length=1, max_length=200)
    contact_person: str | None = Field(default=None, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    billing_address: str | None = Field(default=None, max_length=1000)
    billing_postal_code: str | None = Field(default=None, max_length=20)
    call_consent: bool | None = None
    recording_consent: bool | None = None
    do_not_contact: bool | None = None
    do_not_contact_reason: str | None = Field(default=None, max_length=500)


class CustomerOut(ORMModel):
    id: uuid.UUID
    customer_number: str
    company_name: str
    contact_person: str
    email: str
    phone: str
    billing_address: str
    billing_postal_code: str
    call_consent: bool
    recording_consent: bool
    do_not_contact: bool
    do_not_contact_at: datetime | None
    do_not_contact_reason: str | None
    created_at: datetime
    # Computed from invoices at query time.
    outstanding_balance: Decimal = Decimal("0")
    overdue_balance: Decimal = Decimal("0")
    overdue_invoice_count: int = 0
