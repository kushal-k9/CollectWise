import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, Field

from app.models.enums import (
    DisputeCategory,
    DisputeStatus,
    FollowUpStatus,
    HandoffCategory,
    HandoffStatus,
    PromiseStatus,
    RecordSource,
)
from app.schemas.common import ORMModel


class PromiseCreate(BaseModel):
    invoice_id: uuid.UUID
    promised_date: date
    promised_amount: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)


class PromiseUpdate(BaseModel):
    status: PromiseStatus


class PromiseOut(ORMModel):
    id: uuid.UUID
    invoice_id: uuid.UUID
    invoice_number: str
    customer_id: uuid.UUID
    customer_name: str
    conversation_id: uuid.UUID | None
    promised_amount: Decimal
    currency: str
    promised_date: date
    status: PromiseStatus
    source: RecordSource
    follow_up_status: FollowUpStatus | None
    follow_up_date: date | None
    created_at: datetime


class DisputeCreate(BaseModel):
    invoice_id: uuid.UUID
    category: DisputeCategory
    description: str = Field(min_length=3, max_length=2000)


class DisputeUpdate(BaseModel):
    status: DisputeStatus | None = None
    assigned_to_user_id: uuid.UUID | None = None
    resolution_note: str | None = Field(default=None, max_length=2000)


class DisputeOut(ORMModel):
    id: uuid.UUID
    invoice_id: uuid.UUID
    invoice_number: str
    invoice_amount: Decimal
    currency: str
    customer_id: uuid.UUID
    customer_name: str
    conversation_id: uuid.UUID | None
    category: DisputeCategory
    description: str
    status: DisputeStatus
    source: RecordSource
    assigned_to_user_id: uuid.UUID | None
    assigned_to_name: str | None
    resolution_note: str | None
    resolved_at: datetime | None
    created_at: datetime


class FollowUpCreate(BaseModel):
    invoice_id: uuid.UUID
    scheduled_for: date
    reason: str = Field(default="", max_length=500)


class FollowUpUpdate(BaseModel):
    status: FollowUpStatus | None = None
    scheduled_for: date | None = None


class FollowUpOut(ORMModel):
    id: uuid.UUID
    invoice_id: uuid.UUID
    invoice_number: str
    customer_id: uuid.UUID
    customer_name: str
    payment_promise_id: uuid.UUID | None
    conversation_id: uuid.UUID | None
    scheduled_for: date
    reason: str
    status: FollowUpStatus
    created_by: RecordSource
    created_at: datetime


class HandoffUpdate(BaseModel):
    action: str = Field(pattern=r"^(claim|resolve|reopen)$")
    resolution_note: str | None = Field(default=None, max_length=2000)


class HandoffOut(ORMModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    customer_id: uuid.UUID
    customer_name: str
    invoice_id: uuid.UUID | None
    invoice_number: str | None
    reason: str
    category: HandoffCategory
    summary: str | None
    status: HandoffStatus
    claimed_by_user_id: uuid.UUID | None
    claimed_by_name: str | None
    claimed_at: datetime | None
    resolved_at: datetime | None
    resolution_note: str | None
    created_at: datetime
