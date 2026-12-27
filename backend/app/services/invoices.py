import uuid
from datetime import date
from decimal import Decimal

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationFailedError
from app.core.scope import Scope
from app.models import Invoice, Payment
from app.models.enums import CollectionStatus, FollowUpStatus, InvoiceStatus, PromiseStatus
from app.repositories.collections import FollowUpRepository, PromiseRepository
from app.repositories.customers import CustomerRepository
from app.repositories.invoices import InvoiceRepository, PaymentRepository
from app.schemas.invoice import InvoiceCreate, InvoiceUpdate, PaymentCreate
from app.services import audit

ZERO = Decimal("0")


def settle_status(invoice: Invoice, today: date) -> None:
    """Derives the status of an invoice that is with the customer from its balance and due date.

    Draft, disputed and cancelled invoices are left alone: those states are set by people.
    """
    if invoice.status in (InvoiceStatus.DRAFT, InvoiceStatus.DISPUTED, InvoiceStatus.CANCELLED):
        return
    if invoice.outstanding_balance == ZERO:
        invoice.status = InvoiceStatus.PAID
    elif invoice.is_past_due(today):
        invoice.status = InvoiceStatus.OVERDUE
    elif invoice.outstanding_balance < invoice.amount:
        invoice.status = InvoiceStatus.PARTIALLY_PAID
    else:
        invoice.status = InvoiceStatus.SENT


class InvoiceService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = InvoiceRepository(scope.session, scope.organization_id)
        self.payments = PaymentRepository(scope.session, scope.organization_id)

    async def list(self, *, offset: int, limit: int, **filters):
        return await self.repo.paginate(self.repo.search(today=self.scope.today, **filters), offset, limit)

    async def get(self, invoice_id: uuid.UUID, *, for_update: bool = False) -> Invoice:
        invoice = await self.repo.get(invoice_id, for_update=for_update)
        if not invoice:
            raise NotFoundError("Invoice not found.", code="invoice_not_found")
        return invoice

    async def create(self, data: InvoiceCreate) -> Invoice:
        customer = await CustomerRepository(self.session, self.scope.organization_id).get(data.customer_id)
        if not customer:
            raise NotFoundError("Customer not found.", code="customer_not_found")
        number = data.invoice_number.strip()
        if await self.repo.by_number(number):
            raise ConflictError(f"Invoice {number} already exists.", code="invoice_number_taken")
        invoice = self.repo.add(
            Invoice(
                customer_id=customer.id,
                invoice_number=number,
                amount=data.amount,
                outstanding_balance=data.amount,
                currency=data.currency or self.scope.organization.default_currency,
                issue_date=data.issue_date,
                due_date=data.due_date,
                description=data.description,
                po_number=data.po_number,
                status=data.status,
            )
        )
        settle_status(invoice, self.scope.today)
        await self.session.flush()
        audit.record(
            self.scope,
            "invoice.created",
            "invoice",
            invoice.id,
            f"Invoice {number} for {customer.company_name} was created",
        )
        await self.session.commit()
        return await self.get(invoice.id)

    async def update(self, invoice_id: uuid.UUID, data: InvoiceUpdate) -> Invoice:
        invoice = await self.get(invoice_id, for_update=True)
        changes = data.model_dump(exclude_unset=True)
        if invoice.status in (InvoiceStatus.PAID, InvoiceStatus.CANCELLED):
            raise ConflictError(f"A {invoice.status.value} invoice cannot be edited.", code="invoice_locked")

        if "amount" in changes and changes["amount"] != invoice.amount:
            paid = invoice.amount - invoice.outstanding_balance
            if changes["amount"] < paid:
                raise ValidationFailedError(
                    f"The amount cannot be lower than the {paid} already received on this invoice."
                )
            invoice.amount = changes["amount"]
            invoice.outstanding_balance = changes["amount"] - paid
        for field in ("issue_date", "due_date", "description", "po_number"):
            if field in changes:
                setattr(invoice, field, changes[field])
        if invoice.due_date < invoice.issue_date:
            raise ValidationFailedError("Due date cannot be before the issue date.")
        if changes.get("status") and changes["status"] != invoice.status:
            await self._change_status(invoice, changes["status"])

        settle_status(invoice, self.scope.today)
        audit.record(
            self.scope,
            "invoice.updated",
            "invoice",
            invoice.id,
            f"Invoice {invoice.invoice_number} was updated",
            {"fields": sorted(changes)},
        )
        await self.session.commit()
        return await self.get(invoice.id)

    async def _change_status(self, invoice: Invoice, target: InvoiceStatus) -> None:
        if target == InvoiceStatus.SENT and invoice.status == InvoiceStatus.DRAFT:
            invoice.status = InvoiceStatus.SENT
        elif target == InvoiceStatus.CANCELLED:
            if not self.scope.actor.is_manager:
                raise ForbiddenError("Only a finance manager or admin can cancel an invoice.")
            if invoice.status == InvoiceStatus.DISPUTED:
                raise ConflictError(
                    "Resolve the dispute before cancelling this invoice.", code="invoice_disputed"
                )
            invoice.status = InvoiceStatus.CANCELLED
            invoice.collection_status = CollectionStatus.NONE
            await self._close_collection_work(invoice, PromiseStatus.CANCELLED)
        else:
            raise ValidationFailedError(
                "Status can only be changed to sent or cancelled here. "
                "Paid, overdue and disputed follow from payments, due dates and disputes."
            )

    async def delete(self, invoice_id: uuid.UUID) -> None:
        invoice = await self.get(invoice_id)
        if invoice.status != InvoiceStatus.DRAFT:
            raise ConflictError(
                "Only draft invoices can be deleted. Cancel this one instead.", code="invoice_not_draft"
            )
        audit.record(
            self.scope,
            "invoice.deleted",
            "invoice",
            invoice.id,
            f"Draft invoice {invoice.invoice_number} was deleted",
        )
        await self.session.delete(invoice)
        await self.session.commit()

    async def list_payments(self, invoice_id: uuid.UUID):
        invoice = await self.get(invoice_id)
        return await self.payments.for_invoice(invoice.id)

    async def record_payment(self, invoice_id: uuid.UUID, data: PaymentCreate) -> Payment:
        """The only place an outstanding balance goes down. Requires a signed-in manager or admin."""
        actor = self.scope.actor
        if not actor.user_id or not actor.is_manager:
            raise ForbiddenError("Only a finance manager or admin can record a payment.")
        invoice = await self.get(invoice_id, for_update=True)
        if invoice.status in (InvoiceStatus.DRAFT, InvoiceStatus.CANCELLED, InvoiceStatus.PAID):
            raise ConflictError(f"A payment cannot be recorded on a {invoice.status.value} invoice.")
        if data.amount > invoice.outstanding_balance:
            raise ValidationFailedError(
                f"The payment is larger than the outstanding balance of {invoice.outstanding_balance}."
            )
        if data.received_date > self.scope.today:
            raise ValidationFailedError("The received date cannot be in the future.")

        payment = self.payments.add(
            Payment(
                invoice_id=invoice.id,
                amount=data.amount,
                received_date=data.received_date,
                method=data.method,
                reference=data.reference,
                recorded_by_user_id=actor.user_id,
            )
        )
        invoice.outstanding_balance -= data.amount
        settle_status(invoice, self.scope.today)
        if invoice.outstanding_balance == ZERO:
            invoice.collection_status = CollectionStatus.NONE
            await self._close_collection_work(invoice, PromiseStatus.KEPT)
        await self.session.flush()
        audit.record(
            self.scope,
            "payment.recorded",
            "invoice",
            invoice.id,
            f"Payment of {data.amount} {invoice.currency} recorded on {invoice.invoice_number}",
            {
                "amount": str(data.amount),
                "reference": data.reference,
                "balance": str(invoice.outstanding_balance),
            },
        )
        await self.session.commit()
        return payment

    async def _close_collection_work(self, invoice: Invoice, promise_status: PromiseStatus) -> None:
        promise = await PromiseRepository(self.session, self.scope.organization_id).open_for_invoice(
            invoice.id
        )
        if promise:
            promise.status = promise_status
        for follow_up in await FollowUpRepository(
            self.session, self.scope.organization_id
        ).pending_for_invoice(invoice.id):
            follow_up.status = FollowUpStatus.CANCELLED
