from datetime import timedelta

from app.services.follow_ups import next_business_day
from tests.helpers import TODAY, add_user, make_customer, make_invoice, register


async def _setup(client):
    org = await register(client)
    customer = await make_customer(client, org)
    invoice = await make_invoice(client, org, customer["id"])
    return org, customer, invoice


async def test_promise_schedules_follow_up_and_does_not_mark_paid(client):
    org, _, invoice = await _setup(client)
    h = org["headers"]
    promised = TODAY + timedelta(days=5)
    response = await client.post(
        "/payment-promises",
        headers=h,
        json={"invoice_id": invoice["id"], "promised_date": promised.isoformat()},
    )
    assert response.status_code == 201
    promise = response.json()
    assert (
        promise["promised_amount"] == "1200.00"
        and promise["status"] == "open"
        and promise["source"] == "human"
    )
    assert promise["follow_up_status"] == "scheduled"
    assert promise["follow_up_date"] == next_business_day(promised).isoformat()

    after = (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()
    assert after["collection_status"] == "promise_made"
    assert after["status"] == "overdue" and after["outstanding_balance"] == "1200.00"
    assert (await client.get("/dashboard/summary", headers=h)).json()["promised_amount"] == "1200.00"


async def test_promise_date_and_amount_are_validated(client):
    org, _, invoice = await _setup(client)
    h = org["headers"]

    async def attempt(**fields):
        return await client.post("/payment-promises", headers=h, json={"invoice_id": invoice["id"], **fields})

    assert (await attempt(promised_date=(TODAY - timedelta(days=1)).isoformat())).status_code == 422
    assert (await attempt(promised_date=(TODAY + timedelta(days=200)).isoformat())).status_code == 422
    assert (await attempt(promised_date=TODAY.isoformat(), promised_amount="5000.00")).status_code == 422


async def test_new_promise_replaces_the_open_one(client):
    org, _, invoice = await _setup(client)
    h = org["headers"]
    for days in (3, 7):
        body = {"invoice_id": invoice["id"], "promised_date": (TODAY + timedelta(days=days)).isoformat()}
        assert (await client.post("/payment-promises", headers=h, json=body)).status_code == 201
    promises = (await client.get("/payment-promises", headers=h)).json()["items"]
    assert sorted(p["status"] for p in promises) == ["cancelled", "open"]


async def test_full_payment_keeps_the_promise(client):
    org, _, invoice = await _setup(client)
    h = org["headers"]
    await client.post(
        "/payment-promises", headers=h, json={"invoice_id": invoice["id"], "promised_date": TODAY.isoformat()}
    )
    payment = {"amount": "1200.00", "received_date": TODAY.isoformat(), "method": "bank_transfer"}
    await client.post(f"/invoices/{invoice['id']}/payments", headers=h, json=payment)
    promise = (await client.get("/payment-promises", headers=h)).json()["items"][0]
    assert promise["status"] == "kept" and promise["follow_up_status"] == "cancelled"


async def test_dispute_lifecycle(client):
    admin, _, invoice = await _setup(client)
    agent = await add_user(client, admin, "finance_agent")
    h = admin["headers"]
    body = {
        "invoice_id": invoice["id"],
        "category": "duplicate_invoice",
        "description": "Billed twice in March",
    }
    dispute = (await client.post("/disputes", headers=h, json=body)).json()
    assert dispute["status"] == "open" and dispute["category"] == "duplicate_invoice"
    assert (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()["status"] == "disputed"

    # Raising it again does not create a second dispute.
    again = (await client.post("/disputes", headers=h, json=body)).json()
    assert again["id"] == dispute["id"]

    url = f"/disputes/{dispute['id']}"
    assigned = await client.patch(
        url, headers=h, json={"assigned_to_user_id": agent["user_id"], "status": "under_review"}
    )
    assert assigned.json()["assigned_to_name"] == "Test finance_agent"

    close = {"status": "rejected", "resolution_note": "Second invoice covers April."}
    assert (await client.patch(url, headers=agent["headers"], json=close)).status_code == 403
    assert (await client.patch(url, headers=h, json={"status": "resolved"})).status_code == 422
    assert (await client.patch(url, headers=h, json=close)).json()["status"] == "rejected"

    restored = (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()
    assert restored["status"] == "overdue" and restored["collection_status"] == "none"


async def test_follow_up_scheduling(client):
    org, _, invoice = await _setup(client)
    h = org["headers"]
    when = (TODAY + timedelta(days=4)).isoformat()
    body = {
        "invoice_id": invoice["id"],
        "scheduled_for": when,
        "reason": "Customer is checking with their bank",
    }
    created = await client.post("/follow-ups", headers=h, json=body)
    assert created.status_code == 201 and created.json()["status"] == "scheduled"
    assert (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()[
        "collection_status"
    ] == "follow_up_scheduled"

    past = {**body, "scheduled_for": (TODAY - timedelta(days=1)).isoformat()}
    assert (await client.post("/follow-ups", headers=h, json=past)).status_code == 422

    done = await client.patch(f"/follow-ups/{created.json()['id']}", headers=h, json={"status": "completed"})
    assert done.json()["status"] == "completed"
    assert (await client.get("/follow-ups", headers=h, params={"status": "scheduled"})).json()["total"] == 0


async def test_calls_respect_contact_preferences(client):
    org, customer, _ = await _setup(client)
    h = org["headers"]
    start = {"customer_id": customer["id"], "override_calling_hours": True}

    await client.patch(f"/customers/{customer['id']}", headers=h, json={"call_consent": False})
    assert (await client.post("/conversations", headers=h, json=start)).json()["error"][
        "code"
    ] == "no_call_consent"

    opt_out = {"call_consent": True, "do_not_contact": True, "do_not_contact_reason": "Asked by email"}
    await client.patch(f"/customers/{customer['id']}", headers=h, json=opt_out)
    assert (await client.post("/conversations", headers=h, json=start)).json()["error"][
        "code"
    ] == "do_not_contact"


async def test_calling_hours_are_enforced(client):
    org, customer, _ = await _setup(client)
    h = org["headers"]
    agent = await add_user(client, org, "finance_agent")
    # No calling days at all, so every moment is outside calling hours.
    await client.patch("/organization", headers=h, json={"calling_days": []})
    blocked = await client.post("/conversations", headers=h, json={"customer_id": customer["id"]})
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "outside_calling_hours"
    override = {"customer_id": customer["id"], "override_calling_hours": True}
    assert (await client.post("/conversations", headers=agent["headers"], json=override)).status_code == 403
    assert (await client.post("/conversations", headers=h, json=override)).status_code == 201
