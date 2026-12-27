"""The agent's tool surface: definitions, the policy gate, and audited execution."""

import hashlib
import json
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import structlog
from pydantic import BaseModel, ValidationError

from app.agents.state import AgentState, ConversationMemory
from app.core.errors import AppError, NotFoundError, ValidationFailedError
from app.core.scope import Scope
from app.models import Conversation, Customer, ToolExecution
from app.models.enums import ToolStatus
from app.repositories.conversations import ConversationRepository, ToolExecutionRepository
from app.tools.arguments import to_parameters_schema

log = structlog.get_logger()


@dataclass
class ToolResult:
    data: dict[str, Any]
    # True when the call changed business records. Such results are replayed, not re-run, on a retry.
    committed: bool = False


class ToolDenied(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class ToolContext:
    scope: Scope
    memory: ConversationMemory
    turn_id: str

    @property
    def conversation(self) -> Conversation:
        return self.memory.conversation

    @property
    def customer(self) -> Customer:
        return self.memory.conversation.customer

    @property
    def state(self) -> AgentState:
        return self.memory.state


Handler = Callable[[ToolContext, Any], Awaitable[ToolResult]]


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    args_model: type[BaseModel]
    handler: Handler
    requires_verification: bool = True
    # Promises and follow-ups: refused once the call has been handed to a person or the customer opted out.
    collection_action: bool = False

    def spec(self) -> dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": to_parameters_schema(self.args_model),
            },
        }


@dataclass(frozen=True)
class ToolOutcome:
    name: str
    status: ToolStatus
    payload: dict[str, Any]
    latency_ms: int

    def as_message_content(self) -> str:
        return json.dumps(self.payload, default=str)


@dataclass
class ToolRegistry:
    tools: dict[str, Tool] = field(default_factory=dict)

    def register(self, tool: Tool) -> None:
        self.tools[tool.name] = tool

    def specs(self, only: str | None = None) -> list[dict[str, Any]]:
        return [t.spec() for t in self.tools.values() if only is None or t.name == only]


class ToolExecutor:
    def __init__(self, registry: ToolRegistry, context: ToolContext):
        self.registry = registry
        self.ctx = context
        self.executions = ToolExecutionRepository(context.scope.session, context.scope.organization_id)

    async def execute(self, name: str, raw_arguments: str) -> ToolOutcome:
        started = time.perf_counter()
        arguments: dict[str, Any] = {}
        key = hashlib.sha256(f"{name}:{raw_arguments}".encode()).hexdigest()
        try:
            tool = self.registry.tools.get(name)
            if tool is None:
                raise ToolDenied("unknown_tool", f"There is no tool named {name}.")
            args = self._parse(tool, raw_arguments)
            arguments = args.model_dump(mode="json")
            key = hashlib.sha256(json.dumps([name, arguments], sort_keys=True).encode()).hexdigest()
            self._check_policy(tool)

            previous = await self.executions.committed(self.ctx.conversation.id, key)
            if previous is not None:
                status, payload = ToolStatus.SUCCESS, {**previous.result, "already_recorded": True}
            else:
                result = await tool.handler(self.ctx, args)
                status, payload = (
                    ToolStatus.SUCCESS,
                    {"ok": True, **result.data, "committed": result.committed},
                )
        except ValidationFailedError as exc:
            status, payload = ToolStatus.VALIDATION_ERROR, self._failure(exc.code, exc.message)
        except _InvalidArguments as exc:
            status, payload = ToolStatus.VALIDATION_ERROR, self._failure("invalid_arguments", str(exc))
        except NotFoundError as exc:
            status, payload = ToolStatus.NOT_FOUND, self._failure(exc.code, exc.message)
        except (ToolDenied, AppError) as exc:
            status, payload = ToolStatus.DENIED, self._failure(exc.code, exc.message)
        except Exception as exc:
            log.error("tool_failed", tool=name, conversation_id=str(self.ctx.conversation.id), exc_info=exc)
            status = ToolStatus.ERROR
            payload = self._failure(
                "internal_error", "The action could not be completed. Nothing was recorded."
            )

        if status != ToolStatus.SUCCESS:
            await self._recover()
        latency_ms = int((time.perf_counter() - started) * 1000)
        await self._record(name, arguments, payload, status, latency_ms, key)
        return ToolOutcome(name, status, payload, latency_ms)

    @staticmethod
    def _failure(code: str, message: str) -> dict[str, Any]:
        return {"ok": False, "error": code, "message": message}

    @staticmethod
    def _parse(tool: Tool, raw_arguments: str) -> BaseModel:
        try:
            data = json.loads(raw_arguments or "{}")
        except json.JSONDecodeError as exc:
            raise _InvalidArguments("The arguments were not valid JSON.") from exc
        if not isinstance(data, dict):
            raise _InvalidArguments("The arguments must be a JSON object.")
        try:
            return tool.args_model.model_validate(data)
        except ValidationError as exc:
            problems = "; ".join(
                f"{'.'.join(str(p) for p in e['loc']) or 'arguments'}: {e['msg']}" for e in exc.errors()
            )
            raise _InvalidArguments(problems) from exc

    def _check_policy(self, tool: Tool) -> None:
        state = self.ctx.state
        if tool.requires_verification and not state.identity_verified:
            raise ToolDenied(
                "identity_not_verified",
                "The customer's identity has not been verified. Verify it before using this tool.",
            )
        if tool.collection_action and state.handoff_requested:
            raise ToolDenied(
                "handed_off", "This call has been handed to the finance team. Do not take collection steps."
            )
        if tool.collection_action and state.opt_out_recorded:
            raise ToolDenied(
                "opted_out", "The customer asked not to be contacted. Do not take collection steps."
            )

    async def _recover(self) -> None:
        """Discards anything a failed tool left in the transaction and reloads what the call depends on."""
        session = self.ctx.scope.session
        # Read the ids first: a rollback expires every loaded object.
        organization_id, conversation_id = self.ctx.scope.organization_id, self.ctx.conversation.id
        await session.rollback()
        await session.refresh(self.ctx.scope.organization)
        await ConversationRepository(session, organization_id).get(conversation_id)
        self.ctx.memory.reload()

    async def _record(
        self,
        name: str,
        arguments: dict[str, Any],
        payload: dict[str, Any],
        status: ToolStatus,
        latency_ms: int,
        key: str,
    ) -> None:
        self.ctx.memory.save()
        self.executions.add(
            ToolExecution(
                conversation_id=self.ctx.conversation.id,
                turn_id=self.ctx.turn_id,
                tool_name=name[:80],
                arguments=arguments,
                result=json.loads(json.dumps(payload, default=str)),
                status=status,
                error_code=payload.get("error"),
                latency_ms=latency_ms,
                idempotency_key=key,
            )
        )
        await self.ctx.scope.session.commit()


class _InvalidArguments(Exception):
    pass
