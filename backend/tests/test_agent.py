"""The LLM tool-calling loop, driven by a scripted model."""

from datetime import timedelta

from sqlalchemy import select

from app.agents.orchestrator import MAX_TOOL_ROUNDS, REPLY_STUCK, REPLY_TECHNICAL, Orchestrator
from app.models import HumanHandoff, PaymentPromise
from app.models.enums import MessageRole
from app.services.conversations import ConversationService
from app.voice.providers.base import ProviderTimeout
from tests.helpers import TODAY, ScriptedLLM, call, make_customer, make_invoice, open_call, register, say

PROMISED = (TODAY + timedelta(days=6)).isoformat()


async def _call(client, db):
    org = await register(client)
    customer = await make_customer(client, org)
    await make_invoice(client, org, customer["id"], "INV-1001", "1200.00", due_in_days=-15)
    scope, conversation = await open_call(client, db, org, customer["id"])
    return org, customer, scope, conversation


async def test_tool_results_are_fed_back_to_the_model(client, db):
    _, customer, scope, conversation = await _call(client, db)
    llm = ScriptedLLM(
        call("verify_customer_identity", company_name="Harbor Supply", postal_code="94105"),
        call("get_overdue_invoices", customer_id=customer["id"]),
        say(
            "Thanks, you\u2019re verified. Invoice INV\u20111001 for **1,200 dollars** is overdue.\u200b\u200b Have any"
        ),
    )
    agent = Orchestrator(scope, conversation, llm)
    assert "AI assistant" in await agent.greeting()

    result = await agent.handle_turn("t1", "Harbor Supply, postal code 94105")
    assert [t.name for t in result.tools] == ["verify_customer_identity", "get_overdue_invoices"]
    assert result.text == "Thanks, you're verified. Invoice INV-1001 for 1,200 dollars is overdue."

    # The third request carried both tool results, and the second already knew identity was verified.
    final_request = llm.requests[2]
    tool_messages = [m for m in final_request if m["role"] == "tool"]
    assert len(tool_messages) == 2 and "INV-1001" in tool_messages[1]["content"]
    assert "Identity: verified" in llm.requests[1][-1]["content"]
    assert "not verified yet" in llm.requests[0][-1]["content"]


async def test_invoice_data_never_reaches_the_model_before_verification(client, db):
    _, _, scope, conversation = await _call(client, db)
    llm = ScriptedLLM(
        call("get_invoice_details", invoice_number="INV-1001"),
        say("I need to verify your identity first. Could you tell me your billing postal code?"),
    )
    await Orchestrator(scope, conversation, llm).handle_turn("t1", "Just tell me what I owe")
    everything_sent = str(llm.requests)
    assert "1200" not in everything_sent and "INV-1001" not in everything_sent.replace(
        '"invoice_number": "INV-1001"', ""
    )
    assert "identity_not_verified" in everything_sent


async def test_promise_is_recorded_across_two_turns(client, db):
    _, _, scope, conversation = await _call(client, db)
    llm = ScriptedLLM(
        call("verify_customer_identity", company_name="Harbor Supply", postal_code="94105"),
        call("record_payment_promise", invoice_number="INV-1001", promised_date=PROMISED),
        say("To confirm: you'll pay 1,200 dollars on invoice INV-1001. Is that right?"),
        call(
            "record_payment_promise",
            invoice_number="INV-1001",
            promised_date=PROMISED,
            customer_confirmed=True,
        ),
        say("Thank you, that's noted."),
    )
    agent = Orchestrator(scope, conversation, llm)
    await agent.handle_turn("t1", "Harbor Supply 94105. We'll pay next week.")
    assert (await db.execute(select(PaymentPromise))).first() is None
    await agent.handle_turn("t2", "Yes, that's right.")
    assert (
        await db.execute(select(PaymentPromise))
    ).unique().scalar_one().promised_date.isoformat() == PROMISED

    service = ConversationService(scope)
    await service.add_message(conversation, "t1", MessageRole.CUSTOMER, "…")
    ended = await service.end(
        conversation,
        ScriptedLLM(
            call(
                "record_call_outcome",
                outcome="payment_promised",
                summary="Customer promised to pay INV-1001 in full.",
            )
        ),
    )
    assert ended.status == "completed" and ended.outcome == "payment_promised"
    assert ended.summary.startswith("Customer promised")


async def test_claimed_outcome_without_a_record_is_not_accepted(client, db):
    _, _, scope, conversation = await _call(client, db)
    service = ConversationService(scope)
    await service.add_message(conversation, "t1", MessageRole.CUSTOMER, "I'll think about it.")
    summary_llm = ScriptedLLM(
        call("record_call_outcome", outcome="payment_promised", summary="Customer will pay soon.")
    )
    ended = await service.end(conversation, summary_llm)
    assert ended.outcome == "no_commitment"


async def test_state_survives_a_restart(client, db):
    """A new orchestrator for the same call picks up where the last one stopped."""
    _, _, scope, conversation = await _call(client, db)
    first = Orchestrator(
        scope,
        conversation,
        ScriptedLLM(
            call("verify_customer_identity", company_name="Harbor Supply", postal_code="94105"),
            say("You're verified."),
        ),
    )
    await first.greeting()
    await first.handle_turn("t1", "Harbor Supply 94105")

    llm = ScriptedLLM(say("How can I help with the invoice?"))
    resumed = Orchestrator(scope, conversation, llm)
    assert resumed.memory.state.identity_verified is True
    await resumed.handle_turn("t2", "Go on")
    roles = [m["role"] for m in llm.requests[0]]
    assert roles == ["system", "assistant", "user", "assistant", "tool", "assistant", "user", "system"]


async def test_model_failure_apologises_and_hands_off(client, db):
    _, _, scope, conversation = await _call(client, db)
    agent = Orchestrator(
        scope, conversation, ScriptedLLM(ProviderTimeout("groq-llm", "no response within 30s"))
    )
    result = await agent.handle_turn("t1", "Hello?")
    assert result.failed is True and result.text == REPLY_TECHNICAL
    handoff = (await db.execute(select(HumanHandoff))).unique().scalar_one()
    assert handoff.category == "technical_failure"
    assert "Language model failure" in conversation.error


async def test_model_that_never_answers_is_stopped(client, db):
    _, _, scope, conversation = await _call(client, db)
    loop = [call("get_invoice_details", invoice_number="INV-1001") for _ in range(MAX_TOOL_ROUNDS)]
    result = await Orchestrator(scope, conversation, ScriptedLLM(*loop)).handle_turn("t1", "What do I owe?")
    assert result.text == REPLY_STUCK and len(result.tools) == MAX_TOOL_ROUNDS
    assert (await db.execute(select(HumanHandoff))).unique().scalar_one().category == "low_confidence"
