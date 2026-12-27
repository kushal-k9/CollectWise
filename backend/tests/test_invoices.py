from datetime import timedelta

from tests.helpers import TODAY, add_user, make_customer, make_invoice, register


async def test_invoice_lookup_and_filters(client):
    org = await register(client)
    customer = await make_customer(client, org)
    overdue = await make_invoice(client, org, customer["id"], "INV-1001", due_in_days=-20)
    current = await make_invoice(client, org, customer["id"], "INV-1002", due_in_days=10)
    h = org["headers"]

    assert overdue["status"] == "overdue" and overdue["days_overdue"] == 20
    assert current["status"] == "sent" and current["days_overdue"] == 0

    fetched = (await client.get(f"/invoices/{overdue['id']}", headers=h)).json()
    assert fetched["invoice_number"] == "INV-1001" and fetched["customer_name"] == "Harbor Supply Co."

    only_overdue = (await client.get("/invoices", headers=h, params={"overdue": "true"})).json()
    assert [i["invoice_number"] for i in only_overdue["items"]] == ["INV-1001"]
    by_search = (await client.get("/invoices", headers=h, params={"search": "1002"})).json()
    assert [i["invoice_number"] for i in by_search["items"]] == ["INV-1002"]

    listed = (await client.get("/customers", headers=h, params={"has_overdue": "true"})).json()["items"][0]
    assert listed["overdue_invoice_count"] == 1
    assert listed["overdue_balance"] == "1200.00" and listed["outstanding_balance"] == "2400.00"


async def test_duplicate_invoice_number_is_rejected(client):
    org = await register(client)
    customer = await make_customer(client, org)
    await make_invoice(client, org, customer["id"], "INV-1001")
    body = {
        "customer_id": customer["id"],
        "invoice_number": "INV-1001",
        "amount": "5.00",
        "issue_date": TODAY.isoformat(),
        "due_date": TODAY.isoformat(),
    }
    assert (await client.post("/invoices", headers=org["headers"], json=body)).status_code == 409


async def test_balance_and_paid_status_cannot_be_set_directly(client):
    org = await register(client)
    customer = await make_customer(client, org)
    invoice = await make_invoice(client, org, customer["id"])
    url = f"/invoices/{invoice['id']}"
    assert (await client.patch(url, headers=org["headers"], json={"status": "paid"})).status_code == 422
    ignored = await client.patch(url, headers=org["headers"], json={"outstanding_balance": "0.00"})
    assert ignored.json()["outstanding_balance"] == "1200.00"


async def test_payments_move_the_balance_and_status(client):
    org = await register(client)
    customer = await make_customer(client, org)
    invoice = await make_invoice(client, org, customer["id"], due_in_days=10)
    url = f"/invoices/{invoice['id']}/payments"
    h = org["headers"]
    part = {
        "amount": "500.00",
        "received_date": TODAY.isoformat(),
        "method": "bank_transfer",
        "reference": "TRX-1",
    }

    assert (await client.post(url, headers=h, json=part)).status_code == 201
    after_part = (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()
    assert after_part["outstanding_balance"] == "700.00" and after_part["status"] == "partially_paid"

    too_much = {**part, "amount": "700.01"}
    assert (await client.post(url, headers=h, json=too_much)).status_code == 422

    assert (await client.post(url, headers=h, json={**part, "amount": "700.00"})).status_code == 201
    paid = (await client.get(f"/invoices/{invoice['id']}", headers=h)).json()
    assert paid["outstanding_balance"] == "0.00" and paid["status"] == "paid"
    assert len((await client.get(url, headers=h)).json()) == 2


async def test_finance_agent_cannot_record_payment_or_cancel(client):
    admin = await register(client)
    agent = await add_user(client, admin, "finance_agent")
    customer = await make_customer(client, admin)
    invoice = await make_invoice(client, admin, customer["id"])
    payment = {"amount": "10.00", "received_date": TODAY.isoformat(), "method": "cash"}
    refused = await client.post(f"/invoices/{invoice['id']}/payments", headers=agent["headers"], json=payment)
    assert refused.status_code == 403
    cancel = await client.patch(
        f"/invoices/{invoice['id']}", headers=agent["headers"], json={"status": "cancelled"}
    )
    assert cancel.status_code == 403


async def test_only_drafts_can_be_deleted(client):
    org = await register(client)
    customer = await make_customer(client, org)
    sent = await make_invoice(client, org, customer["id"], "INV-1")
    assert (await client.delete(f"/invoices/{sent['id']}", headers=org["headers"])).status_code == 409


CSV_HEADER = "invoice_number,customer_number,company_name,billing_postal_code,amount,outstanding_balance,issue_date,due_date\n"


async def _import(client, org, body: str, dry_run: bool):
    return await client.post(
        "/invoices/import",
        headers=org["headers"],
        params={"dry_run": str(dry_run).lower()},
        files={"file": ("invoices.csv", body.encode(), "text/csv")},
    )


async def test_csv_import_reports_row_errors_and_writes_nothing(client):
    org = await register(client)
    issue, due = (TODAY - timedelta(days=40)).isoformat(), (TODAY - timedelta(days=10)).isoformat()
    body = CSV_HEADER + (
        f"INV-1,C-1,Cedar Works,10001,100.00,,{issue},{due}\n"
        f"INV-1,C-1,,,50.00,,{issue},{due}\n"  # duplicate number
        f"INV-3,C-2,,,abc,,{issue},{due}\n"  # bad amount
        f"INV-4,C-9,,,20.00,,{issue},{due}\n"  # unknown customer, no name to create it
        f"INV-5,C-1,,,20.00,30.00,{due},{issue}\n"  # dates reversed and balance above amount
    )
    result = (await _import(client, org, body, dry_run=False)).json()
    assert result["imported_invoices"] == 0 and result["failed_rows"] == 4
    assert {e["row"] for e in result["errors"]} == {3, 4, 5, 6}
    assert {"invoice_number", "amount", "company_name"} <= {e["field"] for e in result["errors"]}
    assert (await client.get("/invoices", headers=org["headers"])).json()["total"] == 0
    assert (await client.get("/customers", headers=org["headers"])).json()["total"] == 0


async def test_csv_import_dry_run_then_real(client):
    org = await register(client)
    issue, due = (TODAY - timedelta(days=40)).isoformat(), (TODAY - timedelta(days=10)).isoformat()
    later = (TODAY + timedelta(days=20)).isoformat()
    body = CSV_HEADER + (
        f"INV-1,C-1,Cedar Works,10001,100.00,,{issue},{due}\n"
        f"INV-2,C-1,,,250.00,100.00,{issue},{later}\n"
        f"INV-3,C-2,Birch & Sons,20002,75.50,,{issue},{later}\n"
    )
    preview = (await _import(client, org, body, dry_run=True)).json()
    assert (
        preview["dry_run"] is True and preview["imported_invoices"] == 3 and preview["created_customers"] == 2
    )
    assert (await client.get("/invoices", headers=org["headers"])).json()["total"] == 0

    done = (await _import(client, org, body, dry_run=False)).json()
    assert done["imported_invoices"] == 3 and done["errors"] == []
    invoices = {
        i["invoice_number"]: i
        for i in (await client.get("/invoices", headers=org["headers"])).json()["items"]
    }
    assert invoices["INV-1"]["status"] == "overdue"
    assert (
        invoices["INV-2"]["status"] == "partially_paid"
        and invoices["INV-2"]["outstanding_balance"] == "100.00"
    )
    assert invoices["INV-3"]["customer_name"] == "Birch & Sons"


async def test_csv_import_requires_manager(client):
    admin = await register(client)
    agent = await add_user(client, admin, "finance_agent")
    assert (await _import(client, agent, CSV_HEADER, dry_run=True)).status_code == 403


async def test_dashboard_reflects_stored_invoices(client):
    org = await register(client)
    customer = await make_customer(client, org)
    await make_invoice(client, org, customer["id"], "INV-1", "1000.00", due_in_days=-45)
    await make_invoice(client, org, customer["id"], "INV-2", "400.00", due_in_days=5)
    h = org["headers"]
    summary = (await client.get("/dashboard/summary", headers=h)).json()
    assert summary["total_outstanding"] == "1400.00"
    assert summary["overdue_amount"] == "1000.00" and summary["overdue_invoice_count"] == 1
    aging = {b["bucket"]: b["amount"] for b in (await client.get("/dashboard/aging", headers=h)).json()}
    assert aging["Current"] == "400.00" and aging["31-60 days"] == "1000.00"
    assert len((await client.get("/dashboard/collections", headers=h)).json()) == 6
    assert (await client.get("/dashboard/activity", headers=h)).json()
