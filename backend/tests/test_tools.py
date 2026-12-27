"""The agent's tools: verification, authorization, confirmation and audit."""

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.models import AuditLog, HumanHandoff, PaymentPromise, ToolExecution
from tests.helpers import TODAY, ToolHarness, make_customer, make_invoice, open_call, register

PROMISED = (TODAY + timedelta(days=6)).isoformat()


@pytest.fixture
async def call_setup(client, db):
    org = await register(client)
    customer = await make_customer(client, org)
    other = await make_customer(client, org, company_name="Quarry Ridge LLC", billing_postal_code="60601")
    await make_invoice(client, org, customer["id"], "INV-1001", "1200.00", due_in_days=-15)
    await make_invoice(client, org, customer["id"], "INV-1002", "300.00", due_in_days=20)
    await make_invoice(client, org, other["id"], "INV-2001", "999.00", due_in_days=-5)
    scope, conversation = await open_call(client, db, org, customer["id"])
    return ToolHarness(scope, conversation), org, customer, other


async def _count(db, model) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def test_invoice_tools_are_refused_before_verification(call_setup):
    tools, _, customer, _ = call_setup
    for name, arguments in (
        ("get_overdue_invoices", {"customer_id": customer["id"]}),
        ("get_invoice_details", {"invoice_number": "INV-1001"}),
        ("get_customer_payment_history", {"customer_id": customer["id"]}),
        ("record_payment_promise", {"invoice_number": "INV-1001", "promised_date": PROMISED}),
        (
            "create_invoice_dispute",
            {"invoice_number": "INV-1001", "dispute_category": "other", "dispute_reason": "x y z"},
        ),
        ("schedule_follow_up", {"invoice_number": "INV-1001", "follow_up_date": PROMISED}),
    ):
        outcome = await tools.run(name, **arguments)
        assert outcome.status == "denied", name
        assert outcome.payload["error"] == "identity_not_verified"
        assert "1200" not in outcome.as_message_content()


async def test_identity_verification_accepts_matching_details(call_setup, db):
    tools, _, customer, _ = call_setup
    outcome = await tools.run(
        "verify_customer_identity", company_name="harbor supply company", postal_code="94 105"
    )
    assert outcome.payload["verified"] is True and outcome.payload["customer_id"] == customer["id"]
    assert tools.memory.conversation.identity_verified is True

    by_invoice = await tools.run("get_overdue_invoices", customer_id=customer["id"])
    assert by_invoice.payload["overdue_invoice_count"] == 1
    assert by_invoice.payload["invoices"][0]["invoice_number"] == "INV-1001"
    assert by_invoice.payload["total_overdue"] == "1200.00"


async def test_identity_verification_by_invoice_number(call_setup):
    tools, *_ = call_setup
    outcome = await tools.run(
        "verify_customer_identity", company_name="Harbor Supply Co", invoice_number="inv 1001"
    )
    assert outcome.payload["verified"] is True


async def test_another_customers_invoice_number_does_not_verify(call_setup):
    tools, *_ = call_setup
    outcome = await tools.run(
        "verify_customer_identity", company_name="Harbor Supply Co", invoice_number="INV-2001"
    )
    assert outcome.payload["verified"] is False


async def test_verification_needs_a_second_factor(call_setup):
    tools, *_ = call_setup
    outcome = await tools.run("verify_customer_identity", company_name="Harbor Supply Co")
    assert outcome.status == "denied" and outcome.payload["error"] == "second_factor_missing"
    assert tools.memory.state.verification_attempts == 0


async def test_three_failed_verifications_lock_and_hand_off(call_setup, db):
    tools, *_ = call_setup
    for expected_remaining in (2, 1, 0):
        outcome = await tools.run(
            "verify_customer_identity", company_name="Harbor Supply", postal_code="00000"
        )
        assert outcome.payload["verified"] is False
        assert outcome.payload["attempts_remaining"] == expected_remaining
        # The reply never says which detail was wrong.
        assert "postal" not in outcome.payload["message"].lower()
    assert outcome.payload["handoff_created"] is True
    handoff = (await db.execute(select(HumanHandoff))).scalar_one()
    assert handoff.category == "verification_failed"

    locked = await tools.run("verify_customer_identity", company_name="Harbor Supply", postal_code="94105")
    assert locked.status == "denied" and locked.payload["error"] == "verification_locked"


async def test_invoice_lookup_is_limited_to_the_verified_customer(call_setup):
    tools, _, customer, other = call_setup
    await tools.verify()

    own = await tools.run("get_invoice_details", invoice_number="1001")
    assert own.status == "success" and own.payload["outstanding_balance"] == "1200.00"

    foreign = await tools.run("get_invoice_details", invoice_number="INV-2001")
    missing = await tools.run("get_invoice_details", invoice_number="INV-7777")
    assert foreign.status == missing.status == "not_found"
    assert "999" not in foreign.as_message_content()

    wrong_customer = await tools.run("get_overdue_invoices", customer_id=other["id"])
    assert wrong_customer.status == "denied" and wrong_customer.payload["error"] == "customer_mismatch"


async def test_promise_requires_confirmation_in_a_later_turn(call_setup, db):
    tools, *_ = call_setup
    await tools.verify()
    promise = {"invoice_number": "INV-1001", "promised_date": PROMISED}

    # Asserting confirmation up front records nothing.
    eager = await tools.run("record_payment_promise", **promise, customer_confirmed=True)
    assert eager.payload["recorded"] is False and eager.payload["awaiting_confirmation"] is True
    # Nor does confirming within the same turn the details were proposed in.
    same_turn = await tools.run("record_payment_promise", **promise, customer_confirmed=True)
    assert same_turn.payload["recorded"] is False
    assert await _count(db, PaymentPromise) == 0

    tools.next_turn()
    confirmed = await tools.run("record_payment_promise", **promise, customer_confirmed=True)
    assert confirmed.payload["recorded"] is True and confirmed.payload["promised_amount"] == "1200.00"
    saved = (await db.execute(select(PaymentPromise))).unique().scalar_one()
    assert saved.source == "ai_agent" and saved.conversation_id == tools.memory.conversation.id
    assert saved.invoice.status == "overdue"  # a promise is not a payment


async def test_changed_details_need_a_fresh_confirmation(call_setup, db):
    tools, *_ = call_setup
    await tools.verify()
    await tools.run("record_payment_promise", invoice_number="INV-1001", promised_date=PROMISED)
    tools.next_turn()
    other_date = (TODAY + timedelta(days=9)).isoformat()
    outcome = await tools.run(
        "record_payment_promise", invoice_number="INV-1001", promised_date=other_date, customer_confirmed=True
    )
    assert outcome.payload["recorded"] is False
    assert await _count(db, PaymentPromise) == 0


async def test_retried_promise_is_not_recorded_twice(call_setup, db):
    tools, *_ = call_setup
    await tools.verify()
    promise = {"invoice_number": "INV-1001", "promised_date": PROMISED, "customer_confirmed": True}
    await tools.run("record_payment_promise", invoice_number="INV-1001", promised_date=PROMISED)
    tools.next_turn()
    first = await tools.run("record_payment_promise", **promise)
    retry = await tools.run("record_payment_promise", **promise)
    assert first.payload["recorded"] is True
    assert retry.status == "success" and retry.payload["already_recorded"] is True
    assert await _count(db, PaymentPromise) == 1


async def test_invalid_arguments_are_reported_not_executed(call_setup, db):
    tools, *_ = call_setup
    await tools.verify()
    bad_date = await tools.run(
        "record_payment_promise", invoice_number="INV-1001", promised_date="next Friday"
    )
    assert bad_date.status == "validation_error" and "promised_date" in bad_date.payload["message"]
    past = await tools.run(
        "record_payment_promise",
        invoice_number="INV-1001",
        promised_date=(TODAY - timedelta(days=2)).isoformat(),
    )
    assert past.status == "validation_error" and past.payload["error"] == "date_in_past"
    extra = await tools.run("get_invoice_details", invoice_number="INV-1001", sql="select * from invoices")
    assert extra.status == "validation_error"
    unknown = await tools.run("run_sql", query="select 1")
    assert unknown.status == "denied" and unknown.payload["error"] == "unknown_tool"
    not_json = await tools.run("get_invoice_details")
    assert not_json.status == "validation_error"
    assert await _count(db, PaymentPromise) == 0


async def test_dispute_tool_creates_a_dispute_for_review(call_setup, client):
    tools, org, *_ = call_setup
    await tools.verify()
    outcome = await tools.run(
        "create_invoice_dispute",
        invoice_number="INV-1001",
        dispute_category="incorrect_amount",
        dispute_reason="We agreed 1,000 not 1,200",
    )
    assert outcome.payload["recorded"] is True
    disputes = (await client.get("/disputes", headers=org["headers"])).json()["items"]
    assert disputes[0]["category"] == "incorrect_amount" and disputes[0]["source"] == "ai_agent"
    assert disputes[0]["conversation_id"] == str(tools.memory.conversation.id)

    # Payment is not pursued on a disputed invoice.
    promise = await tools.run("record_payment_promise", invoice_number="INV-1001", promised_date=PROMISED)
    assert promise.status == "validation_error" and promise.payload["error"] == "invoice_not_collectable"


async def test_follow_up_tool(call_setup, client):
    tools, org, *_ = call_setup
    await tools.verify()
    outcome = await tools.run(
        "schedule_follow_up", invoice_number="INV-1001", follow_up_date=PROMISED, reason="Awaiting PO"
    )
    assert outcome.payload["follow_up_date"] == PROMISED
    follow_ups = (await client.get("/follow-ups", headers=org["headers"])).json()["items"]
    assert follow_ups[0]["created_by"] == "ai_agent" and follow_ups[0]["reason"] == "Awaiting PO"


async def test_handoff_stops_collection_actions(call_setup, client):
    tools, org, *_ = call_setup
    await tools.verify()
    handoff = await tools.run(
        "request_human_handoff",
        reason="Customer wants to discuss a payment plan",
        category="sensitive_request",
    )
    assert handoff.payload["recorded"] is True
    assert (await client.get("/handoffs/open-count", headers=org["headers"])).json()["count"] == 1

    for name, arguments in (
        ("record_payment_promise", {"invoice_number": "INV-1001", "promised_date": PROMISED}),
        ("schedule_follow_up", {"invoice_number": "INV-1001", "follow_up_date": PROMISED}),
    ):
        blocked = await tools.run(name, **arguments)
        assert blocked.status == "denied" and blocked.payload["error"] == "handed_off"


async def test_opt_out_takes_effect_immediately(call_setup, client):
    tools, org, customer, _ = call_setup
    outcome = await tools.run(
        "record_call_outcome", outcome="do_not_contact", summary="Customer asked not to be called again."
    )
    assert outcome.payload["recorded"] is True
    stored = (await client.get(f"/customers/{customer['id']}", headers=org["headers"])).json()
    assert stored["do_not_contact"] is True
    start = {"customer_id": customer["id"], "override_calling_hours": True}
    assert (await client.post("/conversations", headers=org["headers"], json=start)).status_code == 409


async def test_every_tool_call_is_logged(call_setup, db):
    tools, *_ = call_setup
    await tools.run("get_invoice_details", invoice_number="INV-1001")  # denied
    await tools.verify()  # success
    await tools.run("schedule_follow_up", invoice_number="INV-1001", follow_up_date=PROMISED)

    executions = (await db.execute(select(ToolExecution).order_by(ToolExecution.created_at))).scalars().all()
    assert [(e.tool_name, e.status) for e in executions] == [
        ("get_invoice_details", "denied"),
        ("verify_customer_identity", "success"),
        ("schedule_follow_up", "success"),
    ]
    assert executions[0].error_code == "identity_not_verified"
    audited = (
        await db.execute(
            select(AuditLog).where(
                AuditLog.actor_type == "ai_agent", AuditLog.action == "follow_up.scheduled"
            )
        )
    ).scalar_one()
    assert audited.conversation_id == tools.memory.conversation.id
