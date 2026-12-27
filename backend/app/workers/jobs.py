"""Scheduled work. Every job selects rows by state, so running one twice changes nothing."""

from datetime import timedelta

import structlog
from sqlalchemy import select, update

from app.core.db import SessionLocal
from app.core.scope import Actor, Scope, local_today
from app.models import (
    Conversation,
    ConversationMessage,
    FollowUp,
    Invoice,
    Organization,
    PaymentPromise,
    ToolExecution,
)
from app.models.base import utcnow
from app.models.enums import (
    CollectionStatus,
    ConversationStatus,
    FollowUpStatus,
    InvoiceStatus,
    PromiseStatus,
)
from app.services import audit
from app.services.conversations import ConversationService
from app.services.follow_ups import FollowUpService
from app.voice.providers.factory import get_providers

log = structlog.get_logger()

STALE_CALL_AFTER = timedelta(minutes=30)
REDACTED = "[removed under the retention policy]"


async def _organizations(session) -> list[Organization]:
    return list((await session.execute(select(Organization))).scalars().all())


async def sweep_overdue(ctx: dict) -> int:
    """Marks invoices overdue once their due date has passed in the organization's own timezone."""
    changed = 0
    async with SessionLocal() as session:
        for organization in await _organizations(session):
            today = local_today(organization.timezone)
            result = await session.execute(
                update(Invoice)
                .where(
                    Invoice.organization_id == organization.id,
                    Invoice.status.in_((InvoiceStatus.SENT, InvoiceStatus.PARTIALLY_PAID)),
                    Invoice.due_date < today,
                    Invoice.outstanding_balance > 0,
                )
                .values(status=InvoiceStatus.OVERDUE, updated_at=utcnow())
            )
            changed += result.rowcount
        await session.commit()
    log.info("sweep_overdue_done", invoices=changed)
    return changed


async def check_promises(ctx: dict) -> int:
    """A promise whose date has passed without the invoice being paid is broken and needs a follow-up."""
    broken = 0
    async with SessionLocal() as session:
        for organization in await _organizations(session):
            scope = Scope(session, organization, Actor.system())
            today = scope.today
            promises = (
                (
                    await session.execute(
                        select(PaymentPromise).where(
                            PaymentPromise.organization_id == organization.id,
                            PaymentPromise.status == PromiseStatus.OPEN,
                            PaymentPromise.promised_date < today,
                        )
                    )
                )
                .unique()
                .scalars()
                .all()
            )
            for promise in promises:
                invoice = await session.get(Invoice, promise.invoice_id)
                promise.status = PromiseStatus.BROKEN
                invoice.collection_status = CollectionStatus.NONE
                FollowUpService(scope).add(invoice, today, "Payment promise was not kept")
                audit.record(
                    scope,
                    "promise.broken",
                    "payment_promise",
                    promise.id,
                    f"Promise on {invoice.invoice_number} passed its date without full payment",
                )
                broken += 1
        await session.commit()
    log.info("check_promises_done", broken=broken)
    return broken


async def surface_due_follow_ups(ctx: dict) -> int:
    due = 0
    async with SessionLocal() as session:
        for organization in await _organizations(session):
            result = await session.execute(
                update(FollowUp)
                .where(
                    FollowUp.organization_id == organization.id,
                    FollowUp.status == FollowUpStatus.SCHEDULED,
                    FollowUp.scheduled_for <= local_today(organization.timezone),
                )
                .values(status=FollowUpStatus.DUE, updated_at=utcnow())
            )
            due += result.rowcount
        await session.commit()
    log.info("surface_due_follow_ups_done", follow_ups=due)
    return due


async def close_stale_conversations(ctx: dict) -> int:
    """Closes calls whose browser went away without ending them."""
    closed = 0
    async with SessionLocal() as session:
        stale = (
            await session.execute(
                select(Conversation.id, Conversation.organization_id).where(
                    Conversation.status == ConversationStatus.ACTIVE,
                    Conversation.updated_at < utcnow() - STALE_CALL_AFTER,
                )
            )
        ).all()
        for conversation_id, organization_id in stale:
            organization = await session.get(Organization, organization_id)
            service = ConversationService(Scope(session, organization, Actor.agent(conversation_id)))
            await service.end(await service.get(conversation_id), get_providers().llm)
            closed += 1
    log.info("close_stale_conversations_done", conversations=closed)
    return closed


async def apply_retention(ctx: dict) -> int:
    """Removes transcript text and tool payloads older than each organization's retention period.

    The call record itself (who, when, outcome, latencies) is kept for reporting.
    """
    redacted = 0
    async with SessionLocal() as session:
        for organization in await _organizations(session):
            if not organization.transcript_retention_days:
                continue
            cutoff = utcnow() - timedelta(days=organization.transcript_retention_days)
            expired = select(Conversation.id).where(
                Conversation.organization_id == organization.id,
                Conversation.ended_at.is_not(None),
                Conversation.ended_at < cutoff,
            )
            result = await session.execute(
                update(ConversationMessage)
                .where(
                    ConversationMessage.conversation_id.in_(expired), ConversationMessage.content != REDACTED
                )
                .values(content=REDACTED)
            )
            redacted += result.rowcount
            await session.execute(
                update(ToolExecution)
                .where(ToolExecution.conversation_id.in_(expired))
                .values(arguments={}, result={"redacted": True})
            )
            await session.execute(
                update(Conversation)
                .where(Conversation.id.in_(expired))
                .values(state={}, summary=None)
                .execution_options(synchronize_session=False)
            )
        await session.commit()
    log.info("apply_retention_done", messages=redacted)
    return redacted
