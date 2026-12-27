import uuid

from app.core.errors import ConflictError, NotFoundError
from app.core.scope import Scope
from app.models import Customer
from app.models.base import utcnow
from app.repositories.customers import CustomerRepository
from app.schemas.customer import CustomerCreate, CustomerOut, CustomerUpdate
from app.services import audit
from app.services.presenters import customer_out


class CustomerService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = CustomerRepository(scope.session, scope.organization_id)

    async def list(
        self, *, search, has_overdue, do_not_contact, offset, limit
    ) -> tuple[list[CustomerOut], int]:
        stmt = self.repo.search(
            search=search, has_overdue=has_overdue, do_not_contact=do_not_contact, today=self.scope.today
        )
        customers, total = await self.repo.paginate(stmt, offset, limit)
        balances = await self.repo.balances([c.id for c in customers], self.scope.today)
        return [customer_out(c, balances.get(c.id)) for c in customers], total

    async def get(self, customer_id: uuid.UUID) -> Customer:
        customer = await self.repo.get(customer_id)
        if not customer:
            raise NotFoundError("Customer not found.", code="customer_not_found")
        return customer

    async def get_out(self, customer_id: uuid.UUID) -> CustomerOut:
        customer = await self.get(customer_id)
        balances = await self.repo.balances([customer.id], self.scope.today)
        return customer_out(customer, balances.get(customer.id))

    async def create(self, data: CustomerCreate) -> Customer:
        taken = await self.repo.numbers()
        number = (data.customer_number or "").strip() or self.next_number(taken)
        if number in taken:
            raise ConflictError(f"Customer number {number} is already in use.", code="customer_number_taken")
        fields = data.model_dump(exclude={"customer_number"})
        fields["email"] = (fields["email"] or "").lower()
        customer = self.repo.add(Customer(customer_number=number, **fields))
        await self.session.flush()
        audit.record(
            self.scope, "customer.created", "customer", customer.id, f"{customer.company_name} was added"
        )
        await self.session.commit()
        return customer

    async def update(self, customer_id: uuid.UUID, data: CustomerUpdate) -> Customer:
        customer = await self.get(customer_id)
        changes = data.model_dump(exclude_unset=True)
        if "email" in changes:
            changes["email"] = (changes["email"] or "").lower()
        if "do_not_contact" in changes and changes["do_not_contact"] != customer.do_not_contact:
            self.set_do_not_contact(
                customer, changes.pop("do_not_contact"), changes.pop("do_not_contact_reason", None)
            )
        else:
            changes.pop("do_not_contact", None)
        for field, value in changes.items():
            setattr(customer, field, value)
        audit.record(
            self.scope,
            "customer.updated",
            "customer",
            customer.id,
            f"{customer.company_name} was updated",
            {"fields": sorted(changes)},
        )
        await self.session.commit()
        return customer

    def set_do_not_contact(self, customer: Customer, value: bool, reason: str | None) -> None:
        """Applies or lifts the opt-out. The caller commits."""
        customer.do_not_contact = value
        customer.do_not_contact_at = utcnow() if value else None
        customer.do_not_contact_reason = reason if value else None
        action = "customer.do_not_contact_set" if value else "customer.do_not_contact_lifted"
        summary = (
            f"{customer.company_name} {'asked not to be contacted' if value else 'can be contacted again'}"
        )
        audit.record(self.scope, action, "customer", customer.id, summary, {"reason": reason})

    async def delete(self, customer_id: uuid.UUID) -> None:
        customer = await self.get(customer_id)
        if await self.repo.has_receivables(customer.id):
            raise ConflictError(
                "This customer still has unpaid invoices and cannot be removed.",
                code="customer_has_receivables",
            )
        customer.deleted_at = utcnow()
        audit.record(
            self.scope, "customer.deleted", "customer", customer.id, f"{customer.company_name} was removed"
        )
        await self.session.commit()

    @staticmethod
    def next_number(taken: set[str]) -> str:
        n = len(taken) + 1
        while f"CUST-{n:04d}" in taken:
            n += 1
        return f"CUST-{n:04d}"
