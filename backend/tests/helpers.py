"""Builders shared by the tests. They go through the public API wherever they can."""

import json
import uuid
from datetime import date, timedelta
from itertools import count

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.state import ConversationMemory
from app.core.scope import Actor, Scope
from app.models import Organization
from app.repositories.conversations import ConversationRepository
from app.tools.handlers import REGISTRY
from app.tools.registry import ToolContext, ToolExecutor, ToolOutcome
from app.voice.providers.base import LLMResult, ToolCall

PASSWORD = "correct-horse-battery"
_sequence = count(1)
TODAY = date.today()


async def register(client: AsyncClient, organization: str = "Northwind Finance") -> dict:
    """Creates an organization with an admin and returns auth headers plus ids."""
    email = f"admin{next(_sequence)}@example.com"
    response = await client.post(
        "/auth/register",
        json={
            "organization_name": organization,
            "full_name": "Ada Admin",
            "email": email,
            "password": PASSWORD,
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return {
        "headers": {"Authorization": f"Bearer {body['access_token']}"},
        "email": email,
        "organization_id": body["organization"]["id"],
        "user_id": body["user"]["id"],
    }


async def add_user(client: AsyncClient, admin: dict, role: str) -> dict:
    email = f"{role}{next(_sequence)}@example.com"
    created = await client.post(
        "/users",
        headers=admin["headers"],
        json={"email": email, "full_name": f"Test {role}", "password": PASSWORD, "role": role},
    )
    assert created.status_code == 201, created.text
    login = await client.post("/auth/login", json={"email": email, "password": PASSWORD})
    return {
        "headers": {"Authorization": f"Bearer {login.json()['access_token']}"},
        "user_id": created.json()["id"],
    }


async def make_customer(client: AsyncClient, org: dict, **fields) -> dict:
    payload = {
        "company_name": "Harbor Supply Co.",
        "contact_person": "Maya Chen",
        "email": "ap@harborsupply.example",
        "billing_postal_code": "94105",
        **fields,
    }
    response = await client.post("/customers", headers=org["headers"], json=payload)
    assert response.status_code == 201, response.text
    return response.json()


async def make_invoice(
    client: AsyncClient,
    org: dict,
    customer_id: str,
    number: str = "INV-1001",
    amount: str = "1200.00",
    due_in_days: int = -15,
) -> dict:
    due = TODAY + timedelta(days=due_in_days)
    response = await client.post(
        "/invoices",
        headers=org["headers"],
        json={
            "customer_id": customer_id,
            "invoice_number": number,
            "amount": amount,
            "issue_date": (due - timedelta(days=30)).isoformat(),
            "due_date": due.isoformat(),
            "description": "Monthly supplies",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def open_call(client: AsyncClient, db: AsyncSession, org: dict, customer_id: str):
    """Starts a call and returns the scope and conversation the agent works with."""
    response = await client.post(
        "/conversations",
        headers=org["headers"],
        json={"customer_id": customer_id, "override_calling_hours": True},
    )
    assert response.status_code == 201, response.text
    conversation_id = uuid.UUID(response.json()["conversation"]["id"])
    organization = await db.get(Organization, uuid.UUID(org["organization_id"]))
    conversation = await ConversationRepository(db, organization.id).get(conversation_id)
    return Scope(db, organization, Actor.agent(conversation_id)), conversation


class ToolHarness:
    """Runs tools the way the orchestrator does, one turn at a time."""

    def __init__(self, scope: Scope, conversation):
        self.scope = scope
        self.memory = ConversationMemory(conversation)
        self.turn = 0

    def next_turn(self) -> None:
        self.turn += 1

    async def run(self, name: str, **arguments) -> ToolOutcome:
        context = ToolContext(self.scope, self.memory, f"turn-{self.turn}")
        return await ToolExecutor(REGISTRY, context).execute(name, json.dumps(arguments))

    async def verify(self) -> ToolOutcome:
        outcome = await self.run(
            "verify_customer_identity", company_name="Harbor Supply", postal_code="94105"
        )
        assert outcome.payload["verified"] is True
        return outcome


def call(name: str, **arguments) -> LLMResult:
    return LLMResult(text=None, tool_calls=[ToolCall(uuid.uuid4().hex, name, json.dumps(arguments))])


def say(text: str) -> LLMResult:
    return LLMResult(text=text)


class ScriptedLLM:
    """Plays back prepared model turns so the agent loop can be tested without a model."""

    name = "scripted"

    def __init__(self, *steps: LLMResult | Exception):
        self.steps = list(steps)
        self.requests: list[list[dict]] = []

    async def complete(self, messages, tools, *, force_tool=None) -> LLMResult:
        self.requests.append(messages)
        if not self.steps:
            raise AssertionError("The agent asked the model for more turns than the test scripted.")
        step = self.steps.pop(0)
        if isinstance(step, Exception):
            raise step
        return step
