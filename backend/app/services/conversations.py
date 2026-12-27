import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from app.agents.orchestrator import Orchestrator
from app.core.errors import ConflictError, ForbiddenError, NotFoundError
from app.core.scope import Scope
from app.models import Conversation, ConversationMessage, Organization
from app.models.base import utcnow
from app.models.enums import ConversationStatus, MessageRole
from app.repositories.conversations import ConversationRepository, MessageRepository, ToolExecutionRepository
from app.repositories.customers import CustomerRepository
from app.repositories.invoices import InvoiceRepository
from app.schemas.conversation import ConversationCreate
from app.services import audit
from app.voice.providers.base import LLMProvider


def within_calling_hours(organization: Organization, now: datetime | None = None) -> bool:
    local = (now or utcnow()).astimezone(ZoneInfo(organization.timezone))
    if local.isoweekday() not in organization.calling_days:
        return False
    return organization.calling_hours_start <= local.time() < organization.calling_hours_end


class ConversationService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = ConversationRepository(scope.session, scope.organization_id)
        self.messages = MessageRepository(scope.session, scope.organization_id)
        self.tool_executions = ToolExecutionRepository(scope.session, scope.organization_id)

    async def list(self, *, customer_id, outcome, offset, limit):
        return await self.repo.paginate(
            self.repo.search(customer_id=customer_id, outcome=outcome), offset, limit
        )

    async def get(self, conversation_id: uuid.UUID) -> Conversation:
        conversation = await self.repo.get(conversation_id)
        if not conversation:
            raise NotFoundError("Call not found.", code="conversation_not_found")
        return conversation

    async def start(self, data: ConversationCreate) -> Conversation:
        org_id = self.scope.organization_id
        customer = await CustomerRepository(self.session, org_id).get(data.customer_id)
        if not customer:
            raise NotFoundError("Customer not found.", code="customer_not_found")
        if customer.do_not_contact:
            raise ConflictError("This customer has asked not to be contacted.", code="do_not_contact")
        if not customer.call_consent:
            raise ConflictError("This customer has not consented to calls.", code="no_call_consent")
        if not within_calling_hours(self.scope.organization):
            if not data.override_calling_hours:
                raise ConflictError(
                    "It is outside the organization's calling hours.", code="outside_calling_hours"
                )
            if not self.scope.actor.is_manager:
                raise ForbiddenError("Only a finance manager or admin can call outside calling hours.")

        invoice = None
        if data.invoice_id:
            invoice = await InvoiceRepository(self.session, org_id).get(data.invoice_id)
            if not invoice or invoice.customer_id != customer.id:
                raise NotFoundError("Invoice not found for this customer.", code="invoice_not_found")

        conversation = self.repo.add(
            Conversation(
                customer_id=customer.id,
                invoice_id=invoice.id if invoice else None,
                started_by_user_id=self.scope.actor.user_id,
            )
        )
        await self.session.flush()
        audit.record(
            self.scope,
            "conversation.started",
            "conversation",
            conversation.id,
            f"AI call started with {customer.company_name}",
            {"outside_calling_hours": data.override_calling_hours},
        )
        await self.session.commit()
        return await self.get(conversation.id)

    async def add_message(
        self, conversation: Conversation, turn_id: str, role: MessageRole, content: str, **metrics
    ) -> ConversationMessage:
        """Adds a transcript line to the current transaction. The caller commits."""
        message = self.messages.add(
            ConversationMessage(
                conversation_id=conversation.id,
                turn_id=turn_id,
                sequence=await self.messages.next_sequence(conversation.id),
                role=role,
                content=content,
                **metrics,
            )
        )
        await self.session.flush()
        return message

    async def end(self, conversation: Conversation, llm: LLMProvider) -> Conversation:
        """Closes a call: settles outcome and summary, stamps the end time. Safe to call twice."""
        if conversation.status != ConversationStatus.ACTIVE:
            return conversation
        turns = await self.messages.customer_turn_count(conversation.id)
        await Orchestrator(self.scope, conversation, llm).finalize(had_customer_turns=turns > 0)
        conversation.status = ConversationStatus.COMPLETED if turns else ConversationStatus.ABANDONED
        conversation.ended_at = utcnow()
        await self.session.commit()
        return await self.get(conversation.id)
