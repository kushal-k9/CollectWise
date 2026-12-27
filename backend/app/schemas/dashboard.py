import uuid
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel


class DashboardSummary(BaseModel):
    currency: str
    total_outstanding: Decimal
    outstanding_invoice_count: int
    overdue_amount: Decimal
    overdue_invoice_count: int
    promised_amount: Decimal
    open_promise_count: int
    open_dispute_count: int
    scheduled_follow_up_count: int
    open_handoff_count: int
    # Invoices in other currencies are left out of the totals rather than added up wrongly.
    other_currency_invoice_count: int


class AgingBucket(BaseModel):
    bucket: str
    amount: Decimal
    invoice_count: int


class CollectionPoint(BaseModel):
    month: str
    invoiced: Decimal
    collected: Decimal


class ActivityItem(BaseModel):
    id: uuid.UUID
    actor_type: str
    actor_name: str | None
    action: str
    entity_type: str
    entity_id: uuid.UUID | None
    summary: str
    created_at: datetime


class OutcomeCount(BaseModel):
    outcome: str
    count: int


class DailyCalls(BaseModel):
    day: str
    calls: int


class CallAnalytics(BaseModel):
    total_calls: int
    completed_calls: int
    successful_conversations: int
    payment_promises_recorded: int
    disputes_detected: int
    human_handoffs: int
    average_call_duration_seconds: float | None
    average_response_latency_ms: float | None
    average_stt_latency_ms: float | None
    average_llm_latency_ms: float | None
    average_tool_latency_ms: float | None
    average_tts_latency_ms: float | None
    tool_executions: int
    tool_success_rate: float | None
    outcome_distribution: list[OutcomeCount]
    calls_per_day: list[DailyCalls]
