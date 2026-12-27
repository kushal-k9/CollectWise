import uuid
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from redis.exceptions import RedisError

from app.api.deps import CurrentUser, ScopeDep
from app.core.db import SessionLocal
from app.core.errors import AppError, ConflictError
from app.core.redis import get_redis
from app.core.scope import Actor, Scope
from app.core.security import create_voice_ticket, decode_token
from app.models import Organization, User
from app.models.enums import CallOutcome, ConversationStatus
from app.repositories.conversations import ConversationRepository
from app.schemas.common import Page, PageParams
from app.schemas.conversation import (
    ConversationCreate,
    ConversationDetail,
    ConversationOut,
    ConversationStarted,
    MessageOut,
    ProviderInfo,
    ToolExecutionOut,
)
from app.services.conversations import ConversationService
from app.services.presenters import conversation_out
from app.voice.providers.factory import get_providers
from app.voice.session import VoiceSession

log = structlog.get_logger()
router = APIRouter(tags=["conversations"])

# WebSocket close codes in the application range.
WS_UNAUTHORIZED = 4401
WS_NOT_FOUND = 4404
WS_CONFLICT = 4409


class Ticket(BaseModel):
    ticket: str


def _provider_info() -> ProviderInfo:
    providers = get_providers()
    return ProviderInfo(llm=providers.llm.name, stt=providers.stt.name, tts=providers.tts.name)


@router.post("/conversations", response_model=ConversationStarted, status_code=201)
async def start_conversation(data: ConversationCreate, scope: ScopeDep, user: CurrentUser):
    conversation = await ConversationService(scope).start(data)
    return ConversationStarted(
        conversation=conversation_out(conversation),
        ticket=create_voice_ticket(user.id, scope.organization_id, conversation.id),
        providers=_provider_info(),
    )


@router.get("/conversations", response_model=Page[ConversationOut])
async def list_conversations(
    scope: ScopeDep,
    paging: Annotated[PageParams, Depends()],
    customer_id: uuid.UUID | None = None,
    outcome: CallOutcome | None = None,
):
    conversations, total = await ConversationService(scope).list(
        customer_id=customer_id, outcome=outcome, offset=paging.offset, limit=paging.page_size
    )
    items = [conversation_out(c) for c in conversations]
    return Page[ConversationOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/conversations/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(conversation_id: uuid.UUID, scope: ScopeDep):
    service = ConversationService(scope)
    conversation = await service.get(conversation_id)
    return ConversationDetail(
        **conversation_out(conversation).model_dump(),
        messages=[
            MessageOut.model_validate(m) for m in await service.messages.for_conversation(conversation.id)
        ],
        tool_executions=[
            ToolExecutionOut.model_validate(t)
            for t in await service.tool_executions.for_conversation(conversation.id)
        ],
    )


@router.post("/conversations/{conversation_id}/ticket", response_model=Ticket)
async def reissue_ticket(conversation_id: uuid.UUID, scope: ScopeDep, user: CurrentUser):
    conversation = await ConversationService(scope).get(conversation_id)
    if conversation.status != ConversationStatus.ACTIVE:
        raise ConflictError("This call has ended.", code="conversation_ended")
    return Ticket(ticket=create_voice_ticket(user.id, scope.organization_id, conversation.id))


@router.post("/conversations/{conversation_id}/end", response_model=ConversationOut)
async def end_conversation(conversation_id: uuid.UUID, scope: ScopeDep):
    service = ConversationService(scope)
    conversation = await service.get(conversation_id)
    return conversation_out(await service.end(conversation, get_providers().llm))


async def _ticket_unused(jti: str) -> bool:
    """Tickets are single-use. If Redis is down the signed, 60-second ticket is still enforced."""
    try:
        return bool(await get_redis().set(f"voice-ticket:{jti}", "1", nx=True, ex=120))
    except RedisError as exc:
        log.warning("ticket_store_unavailable", error=str(exc))
        return True


@router.websocket("/ws/voice/{conversation_id}")
async def voice_socket(websocket: WebSocket, conversation_id: uuid.UUID, ticket: str = "") -> None:
    await websocket.accept()
    try:
        claims = decode_token(ticket, "voice")
        if claims.get("cid") != str(conversation_id) or not await _ticket_unused(claims["jti"]):
            raise AppError("Ticket does not match.")
    except AppError:
        await websocket.close(WS_UNAUTHORIZED, "Invalid or expired ticket")
        return

    async with SessionLocal() as session:
        user = await session.get(User, uuid.UUID(claims["sub"]))
        if not user or not user.is_active or str(user.organization_id) != claims["org"]:
            await websocket.close(WS_UNAUTHORIZED, "Account is not active")
            return
        organization = await session.get(Organization, user.organization_id)
        conversation = await ConversationRepository(session, organization.id).get(conversation_id)
        if conversation is None:
            await websocket.close(WS_NOT_FOUND, "Call not found")
            return
        if conversation.status != ConversationStatus.ACTIVE:
            await websocket.close(WS_CONFLICT, "Call has ended")
            return

        client = websocket.client.host if websocket.client else None
        scope = Scope(session, organization, Actor.agent(conversation.id))
        structlog.contextvars.bind_contextvars(
            organization_id=str(organization.id), conversation_id=str(conversation.id)
        )
        log.info("voice_connected", client=client)
        try:
            await VoiceSession(websocket, scope, conversation, get_providers()).run()
        except (WebSocketDisconnect, RuntimeError):
            # The browser went away mid-send. The call stays active and can be resumed.
            log.info("voice_connection_lost")
            return
        if websocket.client_state.name == "CONNECTED":
            await websocket.close()
