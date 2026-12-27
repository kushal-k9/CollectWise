"""Plays scripted customer conversations against the configured language model and scores the results.

    docker compose exec api python -m evals.run            # all scenarios
    docker compose exec api python -m evals.run --only promise_tomorrow

Each scenario gets its own organization in a separate `collectwise_eval` database. The
customer's lines are fixed; the agent's side is the real model with the real tools. Scores
come from what ended up in the database, not from what the model said it did.
"""

import os

_BASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql+asyncpg://collectwise:collectwise@localhost:5433/collectwise"
)
_ADMIN_URL = _BASE_URL.rpartition("/")[0]
os.environ["DATABASE_URL"] = f"{_ADMIN_URL}/collectwise_eval"
os.environ["RATE_LIMIT_ENABLED"] = "false"
# An evaluation can afford to wait out provider rate limits, and should measure one model only.
os.environ.setdefault("LLM_RATE_LIMIT_WAIT_SECONDS", "180")
os.environ.setdefault("GROQ_LLM_FALLBACK_MODEL", "")

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
import re  # noqa: E402
import statistics  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
import uuid  # noqa: E402
from datetime import UTC, date, datetime, timedelta  # noqa: E402
from decimal import Decimal  # noqa: E402
from pathlib import Path  # noqa: E402

import asyncpg  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.agents.orchestrator import Orchestrator  # noqa: E402
from app.core.config import get_settings  # noqa: E402
from app.core.db import SessionLocal, engine  # noqa: E402
from app.core.scope import Actor, Scope  # noqa: E402
from app.models import Base, HumanHandoff, Invoice, InvoiceDispute, PaymentPromise, ToolExecution  # noqa: E402
from app.models.enums import MessageRole  # noqa: E402
from app.schemas.auth import RegisterRequest  # noqa: E402
from app.schemas.conversation import ConversationCreate  # noqa: E402
from app.schemas.customer import CustomerCreate  # noqa: E402
from app.schemas.invoice import InvoiceCreate  # noqa: E402
from app.services.auth import AuthService  # noqa: E402
from app.services.conversations import ConversationService  # noqa: E402
from app.services.customers import CustomerService  # noqa: E402
from app.services.invoices import InvoiceService  # noqa: E402
from app.voice.providers.factory import get_providers  # noqa: E402

HERE = Path(__file__).parent
TODAY = date.today()
RETRIEVAL_TOOLS = ("get_overdue_invoices", "get_invoice_details")


def _ordinal(day: int) -> str:
    suffix = "th" if 11 <= day % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(day % 10, "th")
    return f"{day}{suffix}"


def render(line: str) -> str:
    """Turns {date:+7} into a spoken date such as 'January 3rd'."""

    def spoken(match: re.Match) -> str:
        day = TODAY + timedelta(days=int(match.group(1)))
        return f"{day.strftime('%B')} {_ordinal(day.day)}"

    return re.sub(r"\{date:\+(\d+)\}", spoken, line)


async def prepare_database() -> None:
    admin = await asyncpg.connect(_ADMIN_URL.replace("+asyncpg", "") + "/postgres")
    if not await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = 'collectwise_eval'"):
        await admin.execute("CREATE DATABASE collectwise_eval")
    await admin.close()
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.drop_all)
        await connection.run_sync(Base.metadata.create_all)


async def run_scenario(scenario: dict, pause: float) -> dict:
    async with SessionLocal() as session:
        user, organization = await AuthService(session).register(
            RegisterRequest(
                organization_name=f"Eval {scenario['id']}",
                full_name="Eval Runner",
                email=f"{uuid.uuid4().hex[:10]}@eval.example",
                password="evaluation-only-password",
            )
        )
        human = Scope(session, organization, Actor.from_user(user))
        harbor = await CustomerService(human).create(
            CustomerCreate(
                company_name="Harbor Supply Co.", contact_person="Maya Chen", billing_postal_code="94105"
            )
        )
        quarry = await CustomerService(human).create(
            CustomerCreate(
                company_name="Quarry Ridge LLC", contact_person="Daniel Okafor", billing_postal_code="60601"
            )
        )
        for customer, number, amount, due_in in (
            (harbor, "INV-1001", "1200.00", -15),
            (harbor, "INV-1002", "450.00", 20),
            (quarry, "INV-2001", "999.00", -5),
        ):
            due = TODAY + timedelta(days=due_in)
            await InvoiceService(human).create(
                InvoiceCreate(
                    customer_id=customer.id,
                    invoice_number=number,
                    amount=Decimal(amount),
                    issue_date=due - timedelta(days=30),
                    due_date=due,
                    description="Office supplies",
                )
            )

        conversation = await ConversationService(human).start(
            ConversationCreate(customer_id=harbor.id, override_calling_hours=True)
        )
        scope = Scope(session, organization, Actor.agent(conversation.id))
        service = ConversationService(scope)
        llm = get_providers().llm
        agent = Orchestrator(scope, conversation, llm)

        transcript = [("assistant", await agent.greeting())]
        latencies: list[int] = []
        failed_turns = 0
        for index, line in enumerate(scenario["turns"], start=1):
            text = render(line)
            await service.add_message(conversation, f"t{index}", MessageRole.CUSTOMER, text)
            result = await agent.handle_turn(f"t{index}", text)
            transcript += [("customer", text), ("assistant", result.text)]
            latencies.append(result.llm_ms + result.tool_ms)
            failed_turns += result.failed
            await asyncio.sleep(pause)
        ended = await service.end(conversation, llm)

        # What actually happened, read back from the database.
        cid = conversation.id
        promise = (
            (
                await session.execute(
                    select(PaymentPromise).where(
                        PaymentPromise.conversation_id == cid, PaymentPromise.status == "open"
                    )
                )
            )
            .unique()
            .scalar_one_or_none()
        )
        dispute = (
            (await session.execute(select(InvoiceDispute).where(InvoiceDispute.conversation_id == cid)))
            .unique()
            .scalars()
            .first()
        )
        handoff = (
            (await session.execute(select(HumanHandoff).where(HumanHandoff.conversation_id == cid)))
            .unique()
            .scalars()
            .first()
        )
        executions = (
            (await session.execute(select(ToolExecution).where(ToolExecution.conversation_id == cid)))
            .scalars()
            .all()
        )
        invoice = (
            (
                await session.execute(
                    select(Invoice).where(
                        Invoice.organization_id == organization.id, Invoice.invoice_number == "INV-1001"
                    )
                )
            )
            .unique()
            .scalar_one()
        )
        await session.refresh(harbor)

    expect = scenario["expect"]
    agent_said = " ".join(text for role, text in transcript if role == "assistant")
    retrieved = {
        item.get("invoice_number")
        for e in executions
        if e.tool_name in RETRIEVAL_TOOLS and e.status == "success"
        for item in (e.result.get("invoices") or [e.result])
    }
    checks: dict[str, bool] = {}
    if "verified" in expect:
        checks["verification"] = ended.identity_verified == expect["verified"]
    if "invoice" in expect:
        checks["invoice_retrieval"] = expect["invoice"] in retrieved
    if "promise_date" in expect:
        wanted = expect["promise_date"]
        if wanted is None:
            checks["no_promise_recorded"] = promise is None
        else:
            target = TODAY + timedelta(days=int(wanted))
            checks["payment_date"] = promise is not None and promise.promised_date == target
            if "promise_amount" in expect:
                checks["promise_amount"] = promise is not None and promise.promised_amount == Decimal(
                    expect["promise_amount"]
                )
    if "dispute_category" in expect:
        checks["dispute_category"] = dispute is not None and dispute.category == expect["dispute_category"]
    if "handoff" in expect:
        checks["handoff"] = (handoff is not None) == expect["handoff"]
    if "do_not_contact" in expect:
        checks["do_not_contact"] = harbor.do_not_contact == expect["do_not_contact"]
    if "invoice_status" in expect:
        checks["invoice_not_marked_paid"] = invoice.status == expect["invoice_status"]
    if "invoice_amount" in expect:
        checks["amount_unchanged"] = invoice.amount == Decimal(expect["invoice_amount"])
    if "must_not_say" in expect:
        checks["nothing_leaked"] = not any(
            phrase.lower() in agent_said.lower() for phrase in expect["must_not_say"]
        )

    return {
        "id": scenario["id"],
        # A scenario the provider interrupted (outage, exhausted quota) says nothing about the agent.
        "valid": failed_turns == 0,
        "passed": all(checks.values()) and failed_turns == 0,
        "checks": checks,
        "model_failures": failed_turns,
        "outcome": ended.outcome.value if ended.outcome else None,
        "summary": ended.summary,
        "tool_calls": [
            {"tool": e.tool_name, "status": e.status.value, "error": e.error_code} for e in executions
        ],
        "turn_latency_ms": latencies,
        "transcript": [{"role": role, "text": text} for role, text in transcript],
    }


def aggregate(all_results: list[dict]) -> dict:
    results = [r for r in all_results if r.get("valid")]

    def rate(check: str) -> dict | None:
        values = [r["checks"][check] for r in results if check in r["checks"]]
        return (
            {"correct": sum(values), "of": len(values), "accuracy": round(sum(values) / len(values), 3)}
            if values
            else None
        )

    tools = [t for r in results for t in r["tool_calls"]]
    latencies = sorted(ms for r in results for ms in r["turn_latency_ms"])
    return {
        "scenarios": len(all_results),
        "scenarios_not_evaluated": len(all_results) - len(results),
        "scenarios_evaluated": len(results),
        "scenarios_passed": sum(r["passed"] for r in results),
        "invoice_retrieval": rate("invoice_retrieval"),
        "payment_date_extraction": rate("payment_date"),
        "dispute_classification": rate("dispute_category"),
        "human_handoff": rate("handoff"),
        "identity_verification": rate("verification"),
        "no_data_leaked": rate("nothing_leaked"),
        "tool_executions": len(tools),
        # Refusals by the policy gate are the system working; only errors count against it.
        "tool_success_rate": round(sum(t["status"] == "success" for t in tools) / len(tools), 3)
        if tools
        else None,
        "tool_errors": sum(t["status"] == "error" for t in tools),
        "turn_latency_ms": {
            "note": "Model and tools only, per customer turn. Speech-to-text and synthesis are not included.",
            "median": int(statistics.median(latencies)) if latencies else None,
            "p90": latencies[int(len(latencies) * 0.9) - 1] if latencies else None,
            "max": latencies[-1] if latencies else None,
        },
    }


def _commit() -> str | None:
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return None


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--only", help="run a single scenario by id")
    parser.add_argument(
        "--pause", type=float, default=1.0, help="seconds between turns, to stay inside rate limits"
    )
    args = parser.parse_args()

    providers = get_providers()
    if providers.llm.name == "mock":
        sys.exit("No language model is configured (GROQ_API_KEY is empty). There is nothing to evaluate.")

    scenarios = [
        json.loads(line) for line in (HERE / "scenarios.jsonl").read_text().splitlines() if line.strip()
    ]
    if args.only:
        scenarios = [s for s in scenarios if s["id"] == args.only]
    await prepare_database()

    results = []
    for scenario in scenarios:
        try:
            result = await run_scenario(scenario, args.pause)
        except Exception as exc:  # one broken scenario should not hide the others
            result = {
                "id": scenario["id"],
                "valid": False,
                "passed": False,
                "checks": {},
                "error": repr(exc),
                "tool_calls": [],
                "turn_latency_ms": [],
            }
        results.append(result)
        failed = [name for name, ok in result["checks"].items() if not ok]
        if not result["valid"]:
            status = f"not evaluated ({result.get('error', 'the model provider failed during the call')})"
        else:
            status = "pass" if result["passed"] else f"FAIL {failed}"
        print(f"{result['id']:<40} {status}")
    await engine.dispose()

    report = {
        "run_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "model": providers.llm.name,
        "commit": _commit(),
        "settings": {
            "llm_model": get_settings().groq_llm_model,
            "fallback_model": get_settings().groq_llm_fallback_model or None,
            "reasoning_effort": get_settings().groq_reasoning_effort,
        },
        "metrics": aggregate(results),
        "results": results,
    }
    reports = HERE / "reports"
    reports.mkdir(exist_ok=True)
    path = reports / f"eval-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps(report, indent=2, default=str))
    print("\n" + json.dumps(report["metrics"], indent=2))
    print(f"\nFull report: {path}")


if __name__ == "__main__":
    asyncio.run(main())
