import uuid

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationFailedError
from app.core.scope import Scope
from app.models import Invoice, InvoiceDispute
from app.models.base import utcnow
from app.models.enums import (
    CollectionStatus,
    DisputeCategory,
    DisputeStatus,
    FollowUpStatus,
    InvoiceStatus,
    PromiseStatus,
)
from app.models.invoice import RECEIVABLE_STATUSES
from app.repositories.collections import DisputeRepository, FollowUpRepository, PromiseRepository
from app.repositories.invoices import InvoiceRepository
from app.schemas.collections import DisputeUpdate
from app.services import audit
from app.services.auth import OrganizationService
from app.services.invoices import settle_status

CLOSED = (DisputeStatus.RESOLVED, DisputeStatus.REJECTED)


class DisputeService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = DisputeRepository(scope.session, scope.organization_id)

    async def list(self, *, status, assigned_to, invoice_id=None, offset, limit):
        stmt = self.repo.search(status=status, assigned_to=assigned_to, invoice_id=invoice_id)
        return await self.repo.paginate(stmt, offset, limit)

    async def get(self, dispute_id: uuid.UUID) -> InvoiceDispute:
        dispute = await self.repo.get(dispute_id)
        if not dispute:
            raise NotFoundError("Dispute not found.", code="dispute_not_found")
        return dispute

    async def create(
        self, invoice_id: uuid.UUID, category: DisputeCategory, description: str
    ) -> InvoiceDispute:
        invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(
            invoice_id, for_update=True
        )
        if not invoice:
            raise NotFoundError("Invoice not found.", code="invoice_not_found")
        return await self.create_for(invoice, category, description)

    async def create_for(
        self, invoice: Invoice, category: DisputeCategory, description: str
    ) -> InvoiceDispute:
        existing = await self.repo.active_for_invoice(invoice.id)
        if existing:
            return existing  # One live dispute per invoice; raising it again changes nothing.
        if invoice.status not in RECEIVABLE_STATUSES:
            raise ValidationFailedError(
                f"A {invoice.status.value} invoice cannot be disputed.", code="invoice_not_disputable"
            )
        dispute = self.repo.add(
            InvoiceDispute(
                invoice_id=invoice.id,
                customer_id=invoice.customer_id,
                conversation_id=self.scope.actor.conversation_id,
                category=category,
                description=description.strip(),
                source=self.scope.actor.type,
                previous_invoice_status=invoice.status,
            )
        )
        # Collection stops while the dispute is open.
        invoice.status = InvoiceStatus.DISPUTED
        invoice.collection_status = CollectionStatus.IN_DISPUTE
        promise = await PromiseRepository(self.session, self.scope.organization_id).open_for_invoice(
            invoice.id
        )
        if promise:
            promise.status = PromiseStatus.CANCELLED
        for follow_up in await FollowUpRepository(
            self.session, self.scope.organization_id
        ).pending_for_invoice(invoice.id):
            follow_up.status = FollowUpStatus.CANCELLED
        await self.session.flush()
        audit.record(
            self.scope,
            "dispute.created",
            "invoice_dispute",
            dispute.id,
            f"{invoice.customer.company_name} disputed {invoice.invoice_number} ({category.value})",
        )
        await self.session.commit()
        return await self.repo.get(dispute.id)

    async def update(self, dispute_id: uuid.UUID, data: DisputeUpdate) -> InvoiceDispute:
        dispute = await self.get(dispute_id)
        changes = data.model_dump(exclude_unset=True)
        if dispute.status in CLOSED:
            raise ConflictError(f"This dispute is already {dispute.status.value}.", code="dispute_closed")

        if "assigned_to_user_id" in changes:
            if changes["assigned_to_user_id"] is not None:
                await OrganizationService(self.scope).get_user(changes["assigned_to_user_id"])
            dispute.assigned_to_user_id = changes["assigned_to_user_id"]
        if "resolution_note" in changes:
            dispute.resolution_note = changes["resolution_note"]

        target = changes.get("status")
        if target and target != dispute.status:
            if target in CLOSED:
                await self._close(dispute, target)
            else:
                dispute.status = target
        audit.record(
            self.scope,
            "dispute.updated",
            "invoice_dispute",
            dispute.id,
            f"Dispute on {dispute.invoice.invoice_number} is {dispute.status.value}",
            {"fields": sorted(changes)},
        )
        await self.session.commit()
        return await self.repo.get(dispute.id)

    async def _close(self, dispute: InvoiceDispute, target: DisputeStatus) -> None:
        actor = self.scope.actor
        if not actor.user_id or not actor.is_manager:
            raise ForbiddenError("Only a finance manager or admin can close a dispute.")
        if not (dispute.resolution_note or "").strip():
            raise ValidationFailedError("Add a resolution note before closing the dispute.")
        dispute.status = target
        dispute.resolved_at = utcnow()
        dispute.resolved_by_user_id = actor.user_id
        invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(
            dispute.invoice_id, for_update=True
        )
        # Back to an open state; the balance and due date decide which one.
        invoice.status = InvoiceStatus.SENT
        invoice.collection_status = CollectionStatus.NONE
        settle_status(invoice, self.scope.today)
