"""Builds API response models from ORM objects, adding the few derived fields the UI needs."""

from datetime import date

from app.models import (
    Conversation,
    Customer,
    FollowUp,
    HumanHandoff,
    Invoice,
    InvoiceDispute,
    PaymentPromise,
)
from app.models.invoice import OPEN_STATUSES
from app.repositories.customers import CustomerBalances
from app.schemas.collections import DisputeOut, FollowUpOut, HandoffOut, PromiseOut
from app.schemas.conversation import ConversationOut
from app.schemas.customer import CustomerOut
from app.schemas.invoice import InvoiceOut


def days_overdue(invoice: Invoice, today: date) -> int:
    if invoice.status in OPEN_STATUSES and invoice.is_past_due(today):
        return (today - invoice.due_date).days
    return 0


def customer_out(customer: Customer, balances: CustomerBalances | None = None) -> CustomerOut:
    out = CustomerOut.model_validate(customer)
    if balances:
        out.outstanding_balance = balances.outstanding
        out.overdue_balance = balances.overdue
        out.overdue_invoice_count = balances.overdue_count
    return out


def invoice_out(invoice: Invoice, today: date) -> InvoiceOut:
    return InvoiceOut(
        id=invoice.id,
        invoice_number=invoice.invoice_number,
        customer_id=invoice.customer_id,
        customer_name=invoice.customer.company_name,
        amount=invoice.amount,
        outstanding_balance=invoice.outstanding_balance,
        currency=invoice.currency,
        issue_date=invoice.issue_date,
        due_date=invoice.due_date,
        status=invoice.status,
        collection_status=invoice.collection_status,
        description=invoice.description,
        po_number=invoice.po_number,
        days_overdue=days_overdue(invoice, today),
        created_at=invoice.created_at,
    )


def promise_out(promise: PaymentPromise) -> PromiseOut:
    follow_up = max(promise.follow_ups, key=lambda f: f.created_at, default=None)
    return PromiseOut(
        id=promise.id,
        invoice_id=promise.invoice_id,
        invoice_number=promise.invoice.invoice_number,
        customer_id=promise.customer_id,
        customer_name=promise.invoice.customer.company_name,
        conversation_id=promise.conversation_id,
        promised_amount=promise.promised_amount,
        currency=promise.invoice.currency,
        promised_date=promise.promised_date,
        status=promise.status,
        source=promise.source,
        follow_up_status=follow_up.status if follow_up else None,
        follow_up_date=follow_up.scheduled_for if follow_up else None,
        created_at=promise.created_at,
    )


def dispute_out(dispute: InvoiceDispute) -> DisputeOut:
    return DisputeOut(
        id=dispute.id,
        invoice_id=dispute.invoice_id,
        invoice_number=dispute.invoice.invoice_number,
        invoice_amount=dispute.invoice.amount,
        currency=dispute.invoice.currency,
        customer_id=dispute.customer_id,
        customer_name=dispute.invoice.customer.company_name,
        conversation_id=dispute.conversation_id,
        category=dispute.category,
        description=dispute.description,
        status=dispute.status,
        source=dispute.source,
        assigned_to_user_id=dispute.assigned_to_user_id,
        assigned_to_name=dispute.assigned_to.full_name if dispute.assigned_to else None,
        resolution_note=dispute.resolution_note,
        resolved_at=dispute.resolved_at,
        created_at=dispute.created_at,
    )


def follow_up_out(follow_up: FollowUp) -> FollowUpOut:
    return FollowUpOut(
        id=follow_up.id,
        invoice_id=follow_up.invoice_id,
        invoice_number=follow_up.invoice.invoice_number,
        customer_id=follow_up.customer_id,
        customer_name=follow_up.invoice.customer.company_name,
        payment_promise_id=follow_up.payment_promise_id,
        conversation_id=follow_up.conversation_id,
        scheduled_for=follow_up.scheduled_for,
        reason=follow_up.reason,
        status=follow_up.status,
        created_by=follow_up.created_by,
        created_at=follow_up.created_at,
    )


def handoff_out(handoff: HumanHandoff) -> HandoffOut:
    return HandoffOut(
        id=handoff.id,
        conversation_id=handoff.conversation_id,
        customer_id=handoff.customer_id,
        customer_name=handoff.customer.company_name,
        invoice_id=handoff.invoice_id,
        invoice_number=handoff.invoice.invoice_number if handoff.invoice else None,
        reason=handoff.reason,
        category=handoff.category,
        summary=handoff.summary,
        status=handoff.status,
        claimed_by_user_id=handoff.claimed_by_user_id,
        claimed_by_name=handoff.claimed_by.full_name if handoff.claimed_by else None,
        claimed_at=handoff.claimed_at,
        resolved_at=handoff.resolved_at,
        resolution_note=handoff.resolution_note,
        created_at=handoff.created_at,
    )


def conversation_out(conversation: Conversation) -> ConversationOut:
    duration = None
    if conversation.ended_at:
        duration = max(0, int((conversation.ended_at - conversation.started_at).total_seconds()))
    return ConversationOut(
        id=conversation.id,
        customer_id=conversation.customer_id,
        customer_name=conversation.customer.company_name,
        invoice_id=conversation.invoice_id,
        invoice_number=conversation.invoice.invoice_number if conversation.invoice else None,
        direction=conversation.direction,
        channel=conversation.channel,
        status=conversation.status,
        started_at=conversation.started_at,
        ended_at=conversation.ended_at,
        duration_seconds=duration,
        identity_verified=conversation.identity_verified,
        outcome=conversation.outcome,
        summary=conversation.summary,
        handoff_requested=conversation.handoff_requested,
        error=conversation.error,
    )
