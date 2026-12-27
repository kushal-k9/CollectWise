import uuid
from datetime import date, timedelta
from decimal import Decimal

from app.core.errors import ConflictError, NotFoundError, ValidationFailedError
from app.core.scope import Scope
from app.models import FollowUp, Invoice, PaymentPromise
from app.models.enums import CollectionStatus, FollowUpStatus, PromiseStatus
from app.models.invoice import OPEN_STATUSES
from app.repositories.collections import FollowUpRepository, PromiseRepository
from app.repositories.invoices import InvoiceRepository
from app.services import audit
from app.services.follow_ups import FollowUpService, next_business_day

MAX_DAYS_AHEAD = 90


class PromiseService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = PromiseRepository(scope.session, scope.organization_id)

    async def list(self, *, status, customer_id, invoice_id=None, offset, limit):
        stmt = self.repo.search(status=status, customer_id=customer_id, invoice_id=invoice_id)
        return await self.repo.paginate(stmt, offset, limit)

    def validate(self, invoice: Invoice, promised_date: date, promised_amount: Decimal | None) -> Decimal:
        """Checks a proposed promise and returns the amount it covers."""
        if invoice.status not in OPEN_STATUSES:
            raise ValidationFailedError(
                f"A payment promise cannot be recorded on a {invoice.status.value} invoice.",
                code="invoice_not_collectable",
            )
        today = self.scope.today
        if promised_date < today:
            raise ValidationFailedError("The promised date is in the past.", code="date_in_past")
        if promised_date > today + timedelta(days=MAX_DAYS_AHEAD):
            raise ValidationFailedError(
                f"The promised date is more than {MAX_DAYS_AHEAD} days away.", code="date_too_far"
            )
        amount = invoice.outstanding_balance if promised_amount is None else promised_amount
        if amount <= 0 or amount > invoice.outstanding_balance:
            raise ValidationFailedError(
                f"The promised amount must be between 0 and the outstanding balance of {invoice.outstanding_balance}.",
                code="amount_out_of_range",
            )
        return amount

    async def create(
        self, invoice_id: uuid.UUID, promised_date: date, promised_amount: Decimal | None
    ) -> PaymentPromise:
        invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(
            invoice_id, for_update=True
        )
        if not invoice:
            raise NotFoundError("Invoice not found.", code="invoice_not_found")
        return await self.create_for(invoice, promised_date, promised_amount)

    async def create_for(
        self, invoice: Invoice, promised_date: date, promised_amount: Decimal | None
    ) -> PaymentPromise:
        amount = self.validate(invoice, promised_date, promised_amount)
        existing = await self.repo.open_for_invoice(invoice.id)
        if existing:
            if existing.promised_date == promised_date and existing.promised_amount == amount:
                return existing  # Already recorded; a retry must not create a second one.
            existing.status = PromiseStatus.CANCELLED
            await self._cancel_follow_ups(existing.id)
            await self.session.flush()

        promise = self.repo.add(
            PaymentPromise(
                invoice_id=invoice.id,
                customer_id=invoice.customer_id,
                conversation_id=self.scope.actor.conversation_id,
                promised_amount=amount,
                promised_date=promised_date,
                source=self.scope.actor.type,
            )
        )
        await self.session.flush()
        # Checked the working day after the promised date, once the payment has had time to arrive.
        FollowUpService(self.scope).add(
            invoice,
            next_business_day(promised_date),
            "Check whether the promised payment arrived",
            payment_promise_id=promise.id,
        )
        invoice.collection_status = CollectionStatus.PROMISE_MADE
        audit.record(
            self.scope,
            "promise.created",
            "payment_promise",
            promise.id,
            f"{invoice.customer.company_name} promised {amount} {invoice.currency} on "
            f"{invoice.invoice_number} by {promised_date.isoformat()}",
            {"superseded": str(existing.id) if existing else None},
        )
        await self.session.commit()
        return await self.repo.get(promise.id)

    async def set_status(self, promise_id: uuid.UUID, status: PromiseStatus) -> PaymentPromise:
        promise = await self.repo.get(promise_id)
        if not promise:
            raise NotFoundError("Payment promise not found.", code="promise_not_found")
        if promise.status != PromiseStatus.OPEN:
            raise ConflictError(f"This promise is already {promise.status.value}.", code="promise_closed")
        if status == PromiseStatus.OPEN:
            return promise
        invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(promise.invoice_id)
        promise.status = status
        await self._cancel_follow_ups(promise.id)
        invoice.collection_status = CollectionStatus.NONE
        if status == PromiseStatus.BROKEN:
            FollowUpService(self.scope).add(invoice, self.scope.today, "Payment promise was not kept")
        audit.record(
            self.scope,
            f"promise.{status.value}",
            "payment_promise",
            promise.id,
            f"Promise on {invoice.invoice_number} marked {status.value}",
        )
        await self.session.commit()
        return await self.repo.get(promise.id)

    async def _cancel_follow_ups(self, promise_id: uuid.UUID) -> None:
        repo = FollowUpRepository(self.session, self.scope.organization_id)
        for follow_up in await repo.all(
            repo.query().where(
                FollowUp.payment_promise_id == promise_id,
                FollowUp.status.in_((FollowUpStatus.SCHEDULED, FollowUpStatus.DUE)),
            )
        ):
            follow_up.status = FollowUpStatus.CANCELLED
