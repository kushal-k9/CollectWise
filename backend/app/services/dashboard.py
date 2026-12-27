"""Figures for the Overview page. Everything is computed from stored records at request time."""

from datetime import date
from decimal import Decimal

from sqlalchemy import and_, case, func, select, text

from app.core.scope import Scope
from app.models import (
    AuditLog,
    FollowUp,
    HumanHandoff,
    Invoice,
    InvoiceDispute,
    Payment,
    PaymentPromise,
    User,
)
from app.models.enums import FollowUpStatus, HandoffStatus, InvoiceStatus, PromiseStatus
from app.models.invoice import RECEIVABLE_STATUSES
from app.repositories.collections import ACTIVE_DISPUTE_STATUSES
from app.repositories.customers import overdue_clause
from app.schemas.dashboard import ActivityItem, AgingBucket, CollectionPoint, DashboardSummary

# Grouping by position keeps the expression (and its bound parameters) identical in SELECT and GROUP BY.
FIRST_COLUMN = text("1")
AGING_BUCKETS = (
    ("Current", None, 0),
    ("1-30 days", 1, 30),
    ("31-60 days", 31, 60),
    ("61-90 days", 61, 90),
    ("90+ days", 91, None),
)


class DashboardService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.org_id = scope.organization_id
        self.currency = scope.organization.default_currency

    def _receivable(self):
        return and_(
            Invoice.organization_id == self.org_id,
            Invoice.status.in_(RECEIVABLE_STATUSES),
            Invoice.outstanding_balance > 0,
        )

    async def summary(self) -> DashboardSummary:
        today = self.scope.today
        in_currency = Invoice.currency == self.currency
        overdue = overdue_clause(today)
        row = (
            await self.session.execute(
                select(
                    func.coalesce(func.sum(case((in_currency, Invoice.outstanding_balance), else_=0)), 0),
                    func.coalesce(func.sum(case((in_currency, 1), else_=0)), 0),
                    func.coalesce(
                        func.sum(case((and_(in_currency, overdue), Invoice.outstanding_balance), else_=0)), 0
                    ),
                    func.coalesce(func.sum(case((and_(in_currency, overdue), 1), else_=0)), 0),
                    func.coalesce(func.sum(case((in_currency, 0), else_=1)), 0),
                ).where(self._receivable())
            )
        ).one()

        promised = (
            await self.session.execute(
                select(func.coalesce(func.sum(PaymentPromise.promised_amount), 0), func.count())
                .join(Invoice, Invoice.id == PaymentPromise.invoice_id)
                .where(
                    PaymentPromise.organization_id == self.org_id,
                    PaymentPromise.status == PromiseStatus.OPEN,
                    in_currency,
                )
            )
        ).one()

        return DashboardSummary(
            currency=self.currency,
            total_outstanding=Decimal(row[0]),
            outstanding_invoice_count=int(row[1]),
            overdue_amount=Decimal(row[2]),
            overdue_invoice_count=int(row[3]),
            other_currency_invoice_count=int(row[4]),
            promised_amount=Decimal(promised[0]),
            open_promise_count=int(promised[1]),
            open_dispute_count=await self._count(
                InvoiceDispute, InvoiceDispute.status.in_(ACTIVE_DISPUTE_STATUSES)
            ),
            scheduled_follow_up_count=await self._count(
                FollowUp, FollowUp.status.in_((FollowUpStatus.SCHEDULED, FollowUpStatus.DUE))
            ),
            open_handoff_count=await self._count(HumanHandoff, HumanHandoff.status == HandoffStatus.OPEN),
        )

    async def _count(self, model, condition) -> int:
        stmt = select(func.count()).where(model.organization_id == self.org_id, condition)
        return (await self.session.execute(stmt)).scalar_one()

    async def aging(self) -> list[AgingBucket]:
        """Unpaid balances grouped by how far past due they are. Disputed invoices are included."""
        today = self.scope.today
        days_late = func.greatest(today - Invoice.due_date, 0)
        bucket = case(
            *[
                (
                    days_late <= high
                    if low is None
                    else (days_late >= low if high is None else days_late.between(low, high)),
                    index,
                )
                for index, (_, low, high) in enumerate(AGING_BUCKETS)
            ]
        )
        stmt = (
            select(bucket, func.sum(Invoice.outstanding_balance), func.count())
            .where(self._receivable(), Invoice.currency == self.currency)
            .group_by(FIRST_COLUMN)
        )
        found = {int(r[0]): (Decimal(r[1]), int(r[2])) for r in (await self.session.execute(stmt)).all()}
        return [
            AgingBucket(
                bucket=label, amount=found.get(i, (Decimal("0"), 0))[0], invoice_count=found.get(i, (0, 0))[1]
            )
            for i, (label, _, _) in enumerate(AGING_BUCKETS)
        ]

    async def collections(self, months: int) -> list[CollectionPoint]:
        """Amount invoiced and amount collected per calendar month."""
        today = self.scope.today
        first = _add_months(today.replace(day=1), -(months - 1))
        invoiced_month = func.to_char(Invoice.issue_date, "YYYY-MM")
        invoiced = dict(
            (
                await self.session.execute(
                    select(invoiced_month, func.sum(Invoice.amount))
                    .where(
                        Invoice.organization_id == self.org_id,
                        Invoice.currency == self.currency,
                        Invoice.status.notin_((InvoiceStatus.DRAFT, InvoiceStatus.CANCELLED)),
                        Invoice.issue_date >= first,
                    )
                    .group_by(FIRST_COLUMN)
                )
            ).all()
        )
        paid_month = func.to_char(Payment.received_date, "YYYY-MM")
        collected = dict(
            (
                await self.session.execute(
                    select(paid_month, func.sum(Payment.amount))
                    .join(Invoice, Invoice.id == Payment.invoice_id)
                    .where(
                        Payment.organization_id == self.org_id,
                        Invoice.currency == self.currency,
                        Payment.received_date >= first,
                    )
                    .group_by(FIRST_COLUMN)
                )
            ).all()
        )
        points = []
        for offset in range(months):
            key = _add_months(first, offset).strftime("%Y-%m")
            points.append(
                CollectionPoint(
                    month=key,
                    invoiced=Decimal(invoiced.get(key, 0)),
                    collected=Decimal(collected.get(key, 0)),
                )
            )
        return points

    async def activity(self, limit: int) -> list[ActivityItem]:
        items, _ = await self.audit_page(0, limit)
        return items

    async def audit_page(self, offset: int, limit: int) -> tuple[list[ActivityItem], int]:
        base = (
            select(AuditLog, User.full_name)
            .outerjoin(User, User.id == AuditLog.actor_user_id)
            .where(AuditLog.organization_id == self.org_id)
        )
        total = (
            await self.session.execute(select(func.count()).where(AuditLog.organization_id == self.org_id))
        ).scalar_one()
        rows = (
            await self.session.execute(base.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit))
        ).all()
        items = [
            ActivityItem(
                id=entry.id,
                actor_type=entry.actor_type,
                actor_name=name,
                action=entry.action,
                entity_type=entry.entity_type,
                entity_id=entry.entity_id,
                summary=entry.summary,
                created_at=entry.created_at,
            )
            for entry, name in rows
        ]
        return items, total


def _add_months(day: date, months: int) -> date:
    index = day.year * 12 + (day.month - 1) + months
    return date(index // 12, index % 12 + 1, 1)
