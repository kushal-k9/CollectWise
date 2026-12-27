import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Self

from pydantic import BaseModel, Field, model_validator

from app.models.enums import CollectionStatus, InvoiceStatus, PaymentMethod
from app.schemas.common import ORMModel

Amount = Field(gt=0, max_digits=14, decimal_places=2)


class InvoiceCreate(BaseModel):
    customer_id: uuid.UUID
    invoice_number: str = Field(min_length=1, max_length=60)
    amount: Decimal = Amount
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    issue_date: date
    due_date: date
    description: str = Field(default="", max_length=2000)
    po_number: str = Field(default="", max_length=60)
    # New invoices are either still being prepared or already with the customer.
    status: InvoiceStatus = InvoiceStatus.SENT

    @model_validator(mode="after")
    def check(self) -> Self:
        if self.due_date < self.issue_date:
            raise ValueError("Due date cannot be before the issue date")
        if self.status not in (InvoiceStatus.DRAFT, InvoiceStatus.SENT):
            raise ValueError("A new invoice must be draft or sent")
        return self


class InvoiceUpdate(BaseModel):
    """Balance and paid status are deliberately absent: they only change through payments."""

    amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    issue_date: date | None = None
    due_date: date | None = None
    description: str | None = Field(default=None, max_length=2000)
    po_number: str | None = Field(default=None, max_length=60)
    status: InvoiceStatus | None = None


class InvoiceOut(ORMModel):
    id: uuid.UUID
    invoice_number: str
    customer_id: uuid.UUID
    customer_name: str
    amount: Decimal
    outstanding_balance: Decimal
    currency: str
    issue_date: date
    due_date: date
    status: InvoiceStatus
    collection_status: CollectionStatus
    description: str
    po_number: str
    days_overdue: int
    created_at: datetime


class PaymentCreate(BaseModel):
    amount: Decimal = Amount
    received_date: date
    method: PaymentMethod
    reference: str = Field(default="", max_length=120)


class PaymentOut(ORMModel):
    id: uuid.UUID
    invoice_id: uuid.UUID
    amount: Decimal
    received_date: date
    method: PaymentMethod
    reference: str
    recorded_by_user_id: uuid.UUID
    created_at: datetime


class ImportRowError(BaseModel):
    row: int
    field: str | None
    message: str


class ImportResult(BaseModel):
    dry_run: bool
    total_rows: int
    imported_invoices: int
    created_customers: int
    failed_rows: int
    errors: list[ImportRowError]
