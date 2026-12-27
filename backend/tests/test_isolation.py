"""One organization must never see or change another's records."""

import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Invoice
from tests.helpers import TODAY, ToolHarness, make_customer, make_invoice, open_call, register


@pytest.fixture
async def two_orgs(client):
    ours = await register(client, "Our Company")
    theirs = await register(client, "Their Company")
    customer = await make_customer(client, theirs)
    invoice = await make_invoice(client, theirs, customer["id"], "INV-9001")
    promise = (
        await client.post(
            "/payment-promises",
            headers=theirs["headers"],
            json={"invoice_id": invoice["id"], "promised_date": TODAY.isoformat()},
        )
    ).json()
    return ours, theirs, customer, invoice, promise


async def test_lists_show_only_own_records(client, two_orgs):
    ours, *_ = two_orgs
    for path in (
        "/customers",
        "/invoices",
        "/payment-promises",
        "/disputes",
        "/follow-ups",
        "/handoffs",
        "/conversations",
    ):
        response = await client.get(path, headers=ours["headers"])
        assert response.status_code == 200, path
        assert response.json()["total"] == 0, path
    summary = (await client.get("/dashboard/summary", headers=ours["headers"])).json()
    assert summary["total_outstanding"] == "0.00" or float(summary["total_outstanding"]) == 0
    assert summary["open_promise_count"] == 0


async def test_other_organizations_records_are_not_found(client, two_orgs):
    ours, _, customer, invoice, promise = two_orgs
    h = ours["headers"]
    assert (await client.get(f"/customers/{customer['id']}", headers=h)).status_code == 404
    assert (
        await client.patch(f"/customers/{customer['id']}", headers=h, json={"phone": "1"})
    ).status_code == 404
    assert (await client.delete(f"/customers/{customer['id']}", headers=h)).status_code == 404
    assert (await client.get(f"/invoices/{invoice['id']}", headers=h)).status_code == 404
    assert (
        await client.patch(f"/invoices/{invoice['id']}", headers=h, json={"description": "x"})
    ).status_code == 404
    assert (await client.get(f"/invoices/{invoice['id']}/payments", headers=h)).status_code == 404
    payment = {"amount": "1.00", "received_date": TODAY.isoformat(), "method": "cash"}
    assert (
        await client.post(f"/invoices/{invoice['id']}/payments", headers=h, json=payment)
    ).status_code == 404
    assert (
        await client.patch(f"/payment-promises/{promise['id']}", headers=h, json={"status": "kept"})
    ).status_code == 404


async def test_cannot_attach_own_records_to_another_organizations(client, two_orgs):
    ours, _, customer, invoice, _ = two_orgs
    h = ours["headers"]
    new_invoice = {
        "customer_id": customer["id"],
        "invoice_number": "INV-1",
        "amount": "10.00",
        "issue_date": TODAY.isoformat(),
        "due_date": TODAY.isoformat(),
    }
    assert (await client.post("/invoices", headers=h, json=new_invoice)).status_code == 404
    promise = {"invoice_id": invoice["id"], "promised_date": TODAY.isoformat()}
    assert (await client.post("/payment-promises", headers=h, json=promise)).status_code == 404
    dispute = {"invoice_id": invoice["id"], "category": "other", "description": "not ours"}
    assert (await client.post("/disputes", headers=h, json=dispute)).status_code == 404
    assert (
        await client.post("/conversations", headers=h, json={"customer_id": customer["id"]})
    ).status_code == 404


async def test_same_invoice_number_can_exist_in_two_organizations(client, two_orgs):
    ours, *_ = two_orgs
    customer = await make_customer(client, ours)
    invoice = await make_invoice(client, ours, customer["id"], "INV-9001")
    assert invoice["invoice_number"] == "INV-9001"


async def test_database_refuses_a_cross_tenant_reference(db, two_orgs):
    """Even if application code were wrong, the composite foreign key holds."""
    ours, _, customer, *_ = two_orgs
    db.add(
        Invoice(
            organization_id=uuid.UUID(ours["organization_id"]),
            customer_id=uuid.UUID(customer["id"]),
            invoice_number="INV-X",
            amount=10,
            outstanding_balance=10,
            currency="USD",
            issue_date=TODAY,
            due_date=TODAY,
        )
    )
    with pytest.raises(IntegrityError):
        await db.flush()
    await db.rollback()


async def test_agent_cannot_reach_another_organizations_invoice(client, db, two_orgs):
    ours, _, _, _, _ = two_orgs
    customer = await make_customer(client, ours)
    await make_invoice(client, ours, customer["id"], "INV-1001")
    scope, conversation = await open_call(client, db, ours, customer["id"])
    tools = ToolHarness(scope, conversation)
    await tools.verify()
    outcome = await tools.run("get_invoice_details", invoice_number="INV-9001")
    assert outcome.status == "not_found"
    assert "1200" not in outcome.as_message_content()
