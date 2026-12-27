import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import ColumnElement, and_, case, exists, func, or_, select

from app.models import Customer, Invoice
from app.models.invoice import OPEN_STATUSES, RECEIVABLE_STATUSES
from app.repositories.base import TenantRepository


def overdue_clause(today: date) -> ColumnElement[bool]:
    """An invoice is overdue when it is still owed and its due date has passed."""
    return and_(
        Invoice.status.in_(OPEN_STATUSES),
        Invoice.due_date < today,
        Invoice.outstanding_balance > 0,
    )


@dataclass(frozen=True)
class CustomerBalances:
    outstanding: Decimal = Decimal("0")
    overdue: Decimal = Decimal("0")
    overdue_count: int = 0


class CustomerRepository(TenantRepository[Customer]):
    model = Customer

    def query(self):
        return super().query().where(Customer.deleted_at.is_(None))

    def search(
        self, *, search: str | None, has_overdue: bool | None, do_not_contact: bool | None, today: date
    ):
        stmt = self.query()
        if search:
            like = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    Customer.company_name.ilike(like),
                    Customer.contact_person.ilike(like),
                    Customer.email.ilike(like),
                    Customer.customer_number.ilike(like),
                )
            )
        if do_not_contact is not None:
            stmt = stmt.where(Customer.do_not_contact.is_(do_not_contact))
        if has_overdue is not None:
            overdue = exists().where(Invoice.customer_id == Customer.id, overdue_clause(today))
            stmt = stmt.where(overdue if has_overdue else ~overdue)
        return stmt.order_by(Customer.company_name, Customer.id)

    async def by_number(self, customer_number: str) -> Customer | None:
        return await self.first(self.query().where(Customer.customer_number == customer_number))

    async def numbers(self) -> set[str]:
        stmt = select(Customer.customer_number).where(Customer.organization_id == self.organization_id)
        return set((await self.session.execute(stmt)).scalars().all())

    async def balances(
        self, customer_ids: Sequence[uuid.UUID], today: date
    ) -> dict[uuid.UUID, CustomerBalances]:
        if not customer_ids:
            return {}
        overdue = overdue_clause(today)
        stmt = (
            select(
                Invoice.customer_id,
                func.coalesce(func.sum(Invoice.outstanding_balance), 0),
                func.coalesce(func.sum(case((overdue, Invoice.outstanding_balance), else_=0)), 0),
                func.coalesce(func.sum(case((overdue, 1), else_=0)), 0),
            )
            .where(
                Invoice.organization_id == self.organization_id,
                Invoice.customer_id.in_(customer_ids),
                Invoice.status.in_(RECEIVABLE_STATUSES),
            )
            .group_by(Invoice.customer_id)
        )
        rows = (await self.session.execute(stmt)).all()
        return {r[0]: CustomerBalances(Decimal(r[1]), Decimal(r[2]), int(r[3])) for r in rows}

    async def has_receivables(self, customer_id: uuid.UUID) -> bool:
        stmt = select(
            exists().where(
                Invoice.organization_id == self.organization_id,
                Invoice.customer_id == customer_id,
                Invoice.status.in_(RECEIVABLE_STATUSES),
                Invoice.outstanding_balance > 0,
            )
        )
        return bool((await self.session.execute(stmt)).scalar())
