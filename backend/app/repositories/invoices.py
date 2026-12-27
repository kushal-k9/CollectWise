import uuid
from collections.abc import Sequence
from datetime import date

from sqlalchemy import or_, select

from app.models import Customer, Invoice, Payment
from app.models.enums import InvoiceStatus
from app.repositories.base import TenantRepository
from app.repositories.customers import overdue_clause


class InvoiceRepository(TenantRepository[Invoice]):
    model = Invoice

    def search(
        self,
        *,
        today: date,
        search: str | None = None,
        status: InvoiceStatus | None = None,
        customer_id: uuid.UUID | None = None,
        overdue: bool | None = None,
        due_from: date | None = None,
        due_to: date | None = None,
    ):
        stmt = self.query()
        if search:
            like = f"%{search.strip()}%"
            stmt = stmt.join(Customer, Customer.id == Invoice.customer_id).where(
                or_(Invoice.invoice_number.ilike(like), Customer.company_name.ilike(like))
            )
        if status:
            stmt = stmt.where(Invoice.status == status)
        if customer_id:
            stmt = stmt.where(Invoice.customer_id == customer_id)
        if overdue is not None:
            stmt = stmt.where(overdue_clause(today) if overdue else ~overdue_clause(today))
        if due_from:
            stmt = stmt.where(Invoice.due_date >= due_from)
        if due_to:
            stmt = stmt.where(Invoice.due_date <= due_to)
        return stmt.order_by(Invoice.due_date, Invoice.invoice_number)

    async def by_number(self, invoice_number: str, *, for_update: bool = False) -> Invoice | None:
        stmt = self.query().where(Invoice.invoice_number == invoice_number.strip())
        if for_update:
            stmt = stmt.with_for_update(of=Invoice)
        return await self.first(stmt)

    async def numbers(self) -> set[str]:
        stmt = select(Invoice.invoice_number).where(Invoice.organization_id == self.organization_id)
        return set((await self.session.execute(stmt)).scalars().all())

    async def overdue_for_customer(self, customer_id: uuid.UUID, today: date) -> Sequence[Invoice]:
        return await self.all(
            self.query()
            .where(Invoice.customer_id == customer_id, overdue_clause(today))
            .order_by(Invoice.due_date)
        )


class PaymentRepository(TenantRepository[Payment]):
    model = Payment

    async def for_invoice(self, invoice_id: uuid.UUID) -> Sequence[Payment]:
        return await self.all(
            self.query().where(Payment.invoice_id == invoice_id).order_by(Payment.received_date.desc())
        )

    async def recent_for_customer(
        self, customer_id: uuid.UUID, limit: int = 10
    ) -> Sequence[tuple[Payment, str]]:
        stmt = (
            select(Payment, Invoice.invoice_number)
            .join(Invoice, Invoice.id == Payment.invoice_id)
            .where(Payment.organization_id == self.organization_id, Invoice.customer_id == customer_id)
            .order_by(Payment.received_date.desc())
            .limit(limit)
        )
        return [(row[0], row[1]) for row in (await self.session.execute(stmt)).all()]
