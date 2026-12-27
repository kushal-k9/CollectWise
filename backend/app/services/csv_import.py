import csv
import io
from datetime import date
from decimal import Decimal

from pydantic import BaseModel, EmailStr, Field, ValidationError, field_validator, model_validator

from app.core.errors import ValidationFailedError
from app.core.scope import Scope
from app.models import Customer, Invoice
from app.models.enums import InvoiceStatus
from app.repositories.customers import CustomerRepository
from app.repositories.invoices import InvoiceRepository
from app.schemas.invoice import ImportResult, ImportRowError
from app.services import audit
from app.services.invoices import settle_status

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000
REQUIRED_COLUMNS = ("invoice_number", "customer_number", "amount", "issue_date", "due_date")
COLUMNS = (
    "invoice_number",
    "customer_number",
    "company_name",
    "contact_person",
    "email",
    "phone",
    "billing_address",
    "billing_postal_code",
    "amount",
    "outstanding_balance",
    "currency",
    "issue_date",
    "due_date",
    "description",
    "po_number",
)
TEMPLATE = (
    ",".join(COLUMNS) + "\nINV-1001,CUST-0001,Example Trading Ltd,Jane Doe,jane@example.com,+15550100,"
    "12 Market Street,94105,1250.00,1250.00,USD,2026-01-05,2026-02-04,Consulting services January,PO-7781\n"
)


class ImportRow(BaseModel):
    invoice_number: str = Field(min_length=1, max_length=60)
    customer_number: str = Field(min_length=1, max_length=40)
    company_name: str = Field(default="", max_length=200)
    contact_person: str = Field(default="", max_length=200)
    email: EmailStr | None = None
    phone: str = Field(default="", max_length=40)
    billing_address: str = Field(default="", max_length=1000)
    billing_postal_code: str = Field(default="", max_length=20)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    outstanding_balance: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    issue_date: date
    due_date: date
    description: str = Field(default="", max_length=2000)
    po_number: str = Field(default="", max_length=60)

    @field_validator("email", "outstanding_balance", "currency", mode="before")
    @classmethod
    def blank_is_missing(cls, value):
        return None if isinstance(value, str) and not value.strip() else value

    @model_validator(mode="after")
    def consistent(self):
        if self.due_date < self.issue_date:
            raise ValueError("due_date cannot be before issue_date")
        if self.outstanding_balance is not None and self.outstanding_balance > self.amount:
            raise ValueError("outstanding_balance cannot be greater than amount")
        return self


class InvoiceImportService:
    """Imports invoices from CSV, creating customers that do not exist yet.

    Every row is validated before anything is written. If any row fails, nothing is
    imported, so a file never ends up half-applied.
    """

    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session

    async def run(self, content: bytes, *, dry_run: bool) -> ImportResult:
        rows = self._read(content)
        customers = CustomerRepository(self.session, self.scope.organization_id)
        invoices = InvoiceRepository(self.session, self.scope.organization_id)
        existing_invoices = await invoices.numbers()
        known_customers = {c.customer_number: c for c in await customers.all(customers.query())}
        # Numbers of removed customers stay reserved.
        reserved_numbers = await customers.numbers() - set(known_customers)

        errors: list[ImportRowError] = []
        valid: list[ImportRow] = []
        seen_invoices: set[str] = set()
        new_customers: dict[str, ImportRow] = {}

        for line, raw in rows:
            try:
                row = ImportRow.model_validate({k: (v or "").strip() for k, v in raw.items() if k in COLUMNS})
            except ValidationError as exc:
                for err in exc.errors():
                    field = str(err["loc"][0]) if err["loc"] else None
                    errors.append(
                        ImportRowError(
                            row=line, field=field, message=err["msg"].removeprefix("Value error, ")
                        )
                    )
                continue
            problems = self._check(
                row, existing_invoices, seen_invoices, known_customers, new_customers, reserved_numbers
            )
            if problems:
                errors.extend(ImportRowError(row=line, field=f, message=m) for f, m in problems)
                continue
            seen_invoices.add(row.invoice_number)
            if row.customer_number not in known_customers:
                new_customers.setdefault(row.customer_number, row)
            valid.append(row)

        failed_rows = len({e.row for e in errors})
        result = ImportResult(
            dry_run=dry_run,
            total_rows=len(rows),
            imported_invoices=0 if errors else len(valid),
            created_customers=0 if errors else len(new_customers),
            failed_rows=failed_rows,
            errors=errors[:500],
        )
        if dry_run or errors:
            return result

        for number, row in new_customers.items():
            known_customers[number] = customers.add(
                Customer(
                    customer_number=number,
                    company_name=row.company_name,
                    contact_person=row.contact_person,
                    email=(row.email or "").lower(),
                    phone=row.phone,
                    billing_address=row.billing_address,
                    billing_postal_code=row.billing_postal_code,
                )
            )
        await self.session.flush()
        today = self.scope.today
        for row in valid:
            invoice = invoices.add(
                Invoice(
                    customer_id=known_customers[row.customer_number].id,
                    invoice_number=row.invoice_number,
                    amount=row.amount,
                    outstanding_balance=row.amount
                    if row.outstanding_balance is None
                    else row.outstanding_balance,
                    currency=row.currency or self.scope.organization.default_currency,
                    issue_date=row.issue_date,
                    due_date=row.due_date,
                    description=row.description,
                    po_number=row.po_number,
                    status=InvoiceStatus.SENT,
                )
            )
            settle_status(invoice, today)
        audit.record(
            self.scope,
            "invoice.imported",
            "invoice",
            None,
            f"{len(valid)} invoices imported from CSV ({len(new_customers)} new customers)",
        )
        await self.session.commit()
        return result

    @staticmethod
    def _check(row, existing_invoices, seen_invoices, known_customers, new_customers, reserved_numbers):
        problems: list[tuple[str, str]] = []
        if row.invoice_number in existing_invoices:
            problems.append(("invoice_number", f"Invoice {row.invoice_number} already exists"))
        elif row.invoice_number in seen_invoices:
            problems.append(
                ("invoice_number", f"Invoice {row.invoice_number} appears more than once in this file")
            )
        if row.customer_number in reserved_numbers:
            problems.append(
                ("customer_number", f"Customer number {row.customer_number} belongs to a removed customer")
            )
        elif row.customer_number not in known_customers and row.customer_number not in new_customers:
            if not row.company_name:
                problems.append(
                    (
                        "company_name",
                        f"Customer {row.customer_number} does not exist; company_name is needed to create it",
                    )
                )
        return problems

    @staticmethod
    def _read(content: bytes) -> list[tuple[int, dict[str, str]]]:
        if len(content) > MAX_BYTES:
            raise ValidationFailedError("The file is larger than 2 MB.")
        try:
            text = content.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValidationFailedError("The file must be UTF-8 encoded CSV.") from exc
        reader = csv.DictReader(io.StringIO(text))
        headers = [h.strip().lower() for h in (reader.fieldnames or [])]
        missing = [c for c in REQUIRED_COLUMNS if c not in headers]
        if missing:
            raise ValidationFailedError(f"Missing required columns: {', '.join(missing)}.")
        reader.fieldnames = headers
        # Line 1 is the header, so the first data row is line 2, matching what a spreadsheet shows.
        rows = [
            (i, row)
            for i, row in enumerate(reader, start=2)
            if any((v or "").strip() for v in row.values() if isinstance(v, str))
        ]
        if not rows:
            raise ValidationFailedError("The file has no data rows.")
        if len(rows) > MAX_ROWS:
            raise ValidationFailedError(
                f"The file has more than {MAX_ROWS} rows. Split it and import in parts."
            )
        return rows
