"""Creates a demo organization with customers, invoices and payments.

    docker compose exec api python -m scripts.seed_demo

For local development and demos only. It does nothing if the demo account already exists.
In production it runs only when SEED_DEMO=true, for a public demo deployment.
"""

import asyncio
import random
import sys
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.scope import Actor, Scope, local_today
from app.models import User
from app.models.enums import DisputeCategory, PaymentMethod, UserRole
from app.schemas.auth import RegisterRequest, UserCreate
from app.schemas.customer import CustomerCreate
from app.schemas.invoice import InvoiceCreate, PaymentCreate
from app.services.auth import AuthService, OrganizationService
from app.services.customers import CustomerService
from app.services.disputes import DisputeService
from app.services.invoices import InvoiceService
from app.services.promises import PromiseService

DEMO_EMAIL = "demo@collectwise.app"
DEMO_PASSWORD = "collectwise-demo"

CUSTOMERS = [
    (
        "Harbor Supply Co.",
        "Maya Chen",
        "ap@harborsupply.example",
        "+1 415 555 0134",
        "88 Pier Road, San Francisco, CA",
        "94105",
    ),
    (
        "Quarry Ridge Construction",
        "Daniel Okafor",
        "accounts@quarryridge.example",
        "+1 312 555 0190",
        "410 W Lake Street, Chicago, IL",
        "60601",
    ),
    (
        "Bluebird Bakery Group",
        "Sofia Marin",
        "finance@bluebirdbakery.example",
        "+1 503 555 0117",
        "17 Alder Avenue, Portland, OR",
        "97205",
    ),
    (
        "Tallgrass Veterinary Clinic",
        "Priya Raman",
        "office@tallgrassvet.example",
        "+1 913 555 0152",
        "2300 Prairie Lane, Overland Park, KS",
        "66210",
    ),
    (
        "Ironwood Fitness",
        "Marcus Bell",
        "billing@ironwoodfit.example",
        "+1 602 555 0176",
        "915 Camelback Road, Phoenix, AZ",
        "85014",
    ),
    (
        "Lanternlight Books",
        "Eleanor Whit",
        "eleanor@lanternlight.example",
        "+1 617 555 0109",
        "4 Beacon Court, Boston, MA",
        "02108",
    ),
    (
        "Saltmarsh Dental",
        "Dr. Owen Hart",
        "admin@saltmarshdental.example",
        "+1 843 555 0141",
        "61 Marsh View, Charleston, SC",
        "29401",
    ),
    (
        "Pinecrest Landscaping",
        "Rosa Delgado",
        "rosa@pinecrestland.example",
        "+1 720 555 0163",
        "780 Spruce Way, Denver, CO",
        "80203",
    ),
    (
        "Copperline Electric",
        "Tom Baird",
        "payables@copperline.example",
        "+1 206 555 0128",
        "1501 Western Avenue, Seattle, WA",
        "98101",
    ),
    (
        "Mapleview Preschool",
        "Hannah Leigh",
        "director@mapleview.example",
        "+1 608 555 0185",
        "33 Orchard Street, Madison, WI",
        "53703",
    ),
]
DESCRIPTIONS = [
    "Office supplies, monthly order",
    "Printer toner and paper",
    "Breakroom supplies",
    "Furniture delivery",
    "Cleaning supplies, quarterly",
    "Ergonomic chairs (4)",
    "Shipping materials",
    "Label printer and labels",
]
# Days until due, relative to today. Negative means overdue.
DUE_OFFSETS = [-95, -72, -48, -33, -21, -12, -6, -2, 5, 14, 26]


async def main() -> None:
    settings = get_settings()
    if settings.environment == "production" and not settings.seed_demo:
        sys.exit("The demo seed is not for production. Set SEED_DEMO=true for a public demo deployment.")
    rng = random.Random(7)

    async with SessionLocal() as session:
        if (await session.execute(select(User).where(User.email == DEMO_EMAIL))).scalar_one_or_none():
            print(f"Demo data already exists. Sign in as {DEMO_EMAIL} / {DEMO_PASSWORD}")
            return

        admin, organization = await AuthService(session).register(
            RegisterRequest(
                organization_name="Meridian Office Supply",
                full_name="Jordan Avery",
                email=DEMO_EMAIL,
                password=DEMO_PASSWORD,
                timezone="America/New_York",
            )
        )
        scope = Scope(session, organization, Actor.from_user(admin))
        team = OrganizationService(scope)
        await team.create_user(
            UserCreate(
                email="manager@collectwise.app",
                full_name="Renee Castillo",
                password=DEMO_PASSWORD,
                role=UserRole.FINANCE_MANAGER,
            )
        )
        await team.create_user(
            UserCreate(
                email="agent@collectwise.app",
                full_name="Sam Whitaker",
                password=DEMO_PASSWORD,
                role=UserRole.FINANCE_AGENT,
            )
        )

        today = local_today(organization.timezone)
        invoices = InvoiceService(scope)
        number = 2400
        created = []
        for company, contact, email, phone, address, postal in CUSTOMERS:
            customer = await CustomerService(scope).create(
                CustomerCreate(
                    company_name=company,
                    contact_person=contact,
                    email=email,
                    phone=phone,
                    billing_address=address,
                    billing_postal_code=postal,
                )
            )
            for offset in rng.sample(DUE_OFFSETS, rng.randint(2, 4)):
                number += 1
                due = today + timedelta(days=offset)
                invoice = await invoices.create(
                    InvoiceCreate(
                        customer_id=customer.id,
                        invoice_number=f"INV-{number}",
                        amount=Decimal(rng.randrange(180, 4200))
                        + Decimal(rng.choice(["0.00", "0.50", "0.75"])),
                        issue_date=due - timedelta(days=30),
                        due_date=due,
                        description=rng.choice(DESCRIPTIONS),
                        po_number=f"PO-{rng.randrange(1000, 9999)}" if rng.random() < 0.6 else "",
                    )
                )
                created.append(invoice)

        # A realistic mix: some invoices settled, some part-paid, one promised, one disputed.
        # The oldest invoices stay unpaid so the aging chart has something in every bucket.
        recent = [i for i in created if i.due_date >= today - timedelta(days=35)]
        for invoice in rng.sample(recent, 7):
            await invoices.record_payment(
                invoice.id,
                PaymentCreate(
                    amount=invoice.amount,
                    received_date=min(today, invoice.due_date + timedelta(days=rng.randint(-5, 9))),
                    method=PaymentMethod.BANK_TRANSFER,
                    reference=f"TRX-{rng.randrange(100000, 999999)}",
                ),
            )
        open_invoices = [i for i in created if i.outstanding_balance > 0]
        for invoice in rng.sample(open_invoices, 4):
            await invoices.record_payment(
                invoice.id,
                PaymentCreate(
                    amount=(invoice.amount / 2).quantize(Decimal("0.01")),
                    received_date=today - timedelta(days=rng.randint(1, 20)),
                    method=PaymentMethod.CARD,
                    reference=f"CARD-{rng.randrange(1000, 9999)}",
                ),
            )
        overdue = [i for i in open_invoices if i.due_date < today]
        await PromiseService(scope).create(overdue[0].id, today + timedelta(days=4), None)
        await DisputeService(scope).create(
            overdue[1].id,
            DisputeCategory.INCORRECT_AMOUNT,
            "Customer says the delivery was short by two boxes.",
        )

    print(f"Demo organization created with {len(CUSTOMERS)} customers and {len(created)} invoices.")
    print(f"Sign in as {DEMO_EMAIL} / {DEMO_PASSWORD}")
    print("Other users: manager@collectwise.app, agent@collectwise.app (same password)")


if __name__ == "__main__":
    asyncio.run(main())
