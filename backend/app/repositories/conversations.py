import uuid
from collections.abc import Sequence

from sqlalchemy import func, select

from app.models import Conversation, ConversationMessage, ToolExecution
from app.models.enums import CallOutcome, MessageRole, ToolStatus
from app.repositories.base import TenantRepository


class ConversationRepository(TenantRepository[Conversation]):
    model = Conversation

    def search(self, *, customer_id: uuid.UUID | None = None, outcome: CallOutcome | None = None):
        stmt = self.query()
        if customer_id:
            stmt = stmt.where(Conversation.customer_id == customer_id)
        if outcome:
            stmt = stmt.where(Conversation.outcome == outcome)
        return stmt.order_by(Conversation.started_at.desc())


class MessageRepository(TenantRepository[ConversationMessage]):
    model = ConversationMessage

    async def for_conversation(self, conversation_id: uuid.UUID) -> Sequence[ConversationMessage]:
        return await self.all(
            self.query()
            .where(ConversationMessage.conversation_id == conversation_id)
            .order_by(ConversationMessage.sequence)
        )

    async def find_turn(self, conversation_id: uuid.UUID, turn_id: str, role: MessageRole):
        return await self.first(
            self.query().where(
                ConversationMessage.conversation_id == conversation_id,
                ConversationMessage.turn_id == turn_id,
                ConversationMessage.role == role,
            )
        )

    async def next_sequence(self, conversation_id: uuid.UUID) -> int:
        stmt = select(func.coalesce(func.max(ConversationMessage.sequence), -1) + 1).where(
            ConversationMessage.conversation_id == conversation_id
        )
        return (await self.session.execute(stmt)).scalar_one()

    async def customer_turn_count(self, conversation_id: uuid.UUID) -> int:
        stmt = select(func.count()).where(
            ConversationMessage.conversation_id == conversation_id,
            ConversationMessage.role == MessageRole.CUSTOMER,
        )
        return (await self.session.execute(stmt)).scalar_one()


class ToolExecutionRepository(TenantRepository[ToolExecution]):
    model = ToolExecution

    async def for_conversation(self, conversation_id: uuid.UUID) -> Sequence[ToolExecution]:
        return await self.all(
            self.query()
            .where(ToolExecution.conversation_id == conversation_id)
            .order_by(ToolExecution.created_at)
        )

    async def committed(self, conversation_id: uuid.UUID, idempotency_key: str) -> ToolExecution | None:
        """A previous successful write with the same arguments, if there was one."""
        return await self.first(
            self.query().where(
                ToolExecution.conversation_id == conversation_id,
                ToolExecution.idempotency_key == idempotency_key,
                ToolExecution.status == ToolStatus.SUCCESS,
                ToolExecution.result["committed"].as_boolean().is_(True),
            )
        )
