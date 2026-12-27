import uuid
from datetime import date, timedelta

from app.core.errors import NotFoundError, ValidationFailedError
from app.core.scope import Scope
from app.models import FollowUp, Invoice
from app.models.enums import CollectionStatus, FollowUpStatus, InvoiceStatus
from app.repositories.collections import FollowUpRepository
from app.repositories.invoices import InvoiceRepository
from app.schemas.collections import FollowUpUpdate
from app.services import audit

MAX_DAYS_AHEAD = 90


def next_business_day(day: date) -> date:
    day += timedelta(days=1)
    while day.isoweekday() > 5:
        day += timedelta(days=1)
    return day


class FollowUpService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = FollowUpRepository(scope.session, scope.organization_id)

    async def list(self, *, status, invoice_id=None, offset, limit):
        stmt = self.repo.search(status=status, invoice_id=invoice_id)
        return await self.repo.paginate(stmt, offset, limit)

    def validate_date(self, scheduled_for: date) -> None:
        today = self.scope.today
        if scheduled_for < today:
            raise ValidationFailedError("A follow-up cannot be scheduled in the past.", code="date_in_past")
        if scheduled_for > today + timedelta(days=MAX_DAYS_AHEAD):
            raise ValidationFailedError(
                f"A follow-up cannot be more than {MAX_DAYS_AHEAD} days away.", code="date_too_far"
            )

    def add(
        self,
        invoice: Invoice,
        scheduled_for: date,
        reason: str,
        *,
        payment_promise_id: uuid.UUID | None = None,
    ) -> FollowUp:
        """Adds a follow-up to the current transaction. The caller commits."""
        follow_up = self.repo.add(
            FollowUp(
                invoice_id=invoice.id,
                customer_id=invoice.customer_id,
                payment_promise_id=payment_promise_id,
                conversation_id=self.scope.actor.conversation_id,
                scheduled_for=scheduled_for,
                reason=reason,
                created_by=self.scope.actor.type,
            )
        )
        if invoice.collection_status == CollectionStatus.NONE:
            invoice.collection_status = CollectionStatus.FOLLOW_UP_SCHEDULED
        return follow_up

    async def create(self, invoice_id: uuid.UUID, scheduled_for: date, reason: str) -> FollowUp:
        invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(invoice_id)
        if not invoice:
            raise NotFoundError("Invoice not found.", code="invoice_not_found")
        return await self.create_for(invoice, scheduled_for, reason)

    async def create_for(self, invoice: Invoice, scheduled_for: date, reason: str) -> FollowUp:
        if invoice.status in (InvoiceStatus.PAID, InvoiceStatus.CANCELLED, InvoiceStatus.DRAFT):
            raise ValidationFailedError(f"A {invoice.status.value} invoice does not need a follow-up.")
        self.validate_date(scheduled_for)
        # The same follow-up asked for twice is one follow-up.
        for existing in await self.repo.pending_for_invoice(invoice.id):
            if existing.scheduled_for == scheduled_for and existing.payment_promise_id is None:
                return existing
        follow_up = self.add(invoice, scheduled_for, reason)
        await self.session.flush()
        audit.record(
            self.scope,
            "follow_up.scheduled",
            "follow_up",
            follow_up.id,
            f"Follow-up on {invoice.invoice_number} scheduled for {scheduled_for.isoformat()}",
        )
        await self.session.commit()
        return await self.repo.get(follow_up.id)

    async def update(self, follow_up_id: uuid.UUID, data: FollowUpUpdate) -> FollowUp:
        follow_up = await self.repo.get(follow_up_id)
        if not follow_up:
            raise NotFoundError("Follow-up not found.", code="follow_up_not_found")
        if data.scheduled_for and data.scheduled_for != follow_up.scheduled_for:
            self.validate_date(data.scheduled_for)
            follow_up.scheduled_for = data.scheduled_for
            follow_up.status = FollowUpStatus.SCHEDULED
        if data.status:
            follow_up.status = data.status
        audit.record(
            self.scope,
            "follow_up.updated",
            "follow_up",
            follow_up.id,
            f"Follow-up on {follow_up.invoice.invoice_number} marked {follow_up.status.value}",
        )
        await self.session.commit()
        return follow_up
