import uuid

from sqlalchemy import func, select

from app.models import FollowUp, HumanHandoff, InvoiceDispute, PaymentPromise
from app.models.enums import DisputeStatus, FollowUpStatus, HandoffStatus, PromiseStatus
from app.repositories.base import TenantRepository

ACTIVE_DISPUTE_STATUSES = (DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW)
PENDING_FOLLOW_UP_STATUSES = (FollowUpStatus.SCHEDULED, FollowUpStatus.DUE)


class PromiseRepository(TenantRepository[PaymentPromise]):
    model = PaymentPromise

    def search(
        self,
        *,
        status: PromiseStatus | None = None,
        customer_id: uuid.UUID | None = None,
        invoice_id: uuid.UUID | None = None,
    ):
        stmt = self.query()
        if status:
            stmt = stmt.where(PaymentPromise.status == status)
        if customer_id:
            stmt = stmt.where(PaymentPromise.customer_id == customer_id)
        if invoice_id:
            stmt = stmt.where(PaymentPromise.invoice_id == invoice_id)
        return stmt.order_by(PaymentPromise.promised_date.desc(), PaymentPromise.created_at.desc())

    async def open_for_invoice(self, invoice_id: uuid.UUID) -> PaymentPromise | None:
        return await self.first(
            self.query().where(
                PaymentPromise.invoice_id == invoice_id, PaymentPromise.status == PromiseStatus.OPEN
            )
        )


class DisputeRepository(TenantRepository[InvoiceDispute]):
    model = InvoiceDispute

    def search(
        self,
        *,
        status: DisputeStatus | None = None,
        assigned_to: uuid.UUID | None = None,
        invoice_id: uuid.UUID | None = None,
    ):
        stmt = self.query()
        if status:
            stmt = stmt.where(InvoiceDispute.status == status)
        if assigned_to:
            stmt = stmt.where(InvoiceDispute.assigned_to_user_id == assigned_to)
        if invoice_id:
            stmt = stmt.where(InvoiceDispute.invoice_id == invoice_id)
        return stmt.order_by(InvoiceDispute.created_at.desc())

    async def active_for_invoice(self, invoice_id: uuid.UUID) -> InvoiceDispute | None:
        return await self.first(
            self.query().where(
                InvoiceDispute.invoice_id == invoice_id, InvoiceDispute.status.in_(ACTIVE_DISPUTE_STATUSES)
            )
        )


class FollowUpRepository(TenantRepository[FollowUp]):
    model = FollowUp

    def search(self, *, status: FollowUpStatus | None = None, invoice_id: uuid.UUID | None = None):
        stmt = self.query()
        if status:
            stmt = stmt.where(FollowUp.status == status)
        if invoice_id:
            stmt = stmt.where(FollowUp.invoice_id == invoice_id)
        return stmt.order_by(FollowUp.scheduled_for, FollowUp.created_at)

    async def pending_for_invoice(self, invoice_id: uuid.UUID):
        return await self.all(
            self.query().where(
                FollowUp.invoice_id == invoice_id, FollowUp.status.in_(PENDING_FOLLOW_UP_STATUSES)
            )
        )


class HandoffRepository(TenantRepository[HumanHandoff]):
    model = HumanHandoff

    def search(self, *, status: HandoffStatus | None = None):
        stmt = self.query()
        if status:
            stmt = stmt.where(HumanHandoff.status == status)
        return stmt.order_by(HumanHandoff.created_at.desc())

    async def for_conversation(self, conversation_id: uuid.UUID) -> HumanHandoff | None:
        return await self.first(self.query().where(HumanHandoff.conversation_id == conversation_id))

    async def open_count(self) -> int:
        stmt = select(func.count()).where(
            HumanHandoff.organization_id == self.organization_id, HumanHandoff.status == HandoffStatus.OPEN
        )
        return (await self.session.execute(stmt)).scalar_one()
