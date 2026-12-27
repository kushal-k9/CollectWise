import uuid

from app.core.errors import ConflictError, NotFoundError
from app.core.scope import Scope
from app.models import Conversation, HumanHandoff
from app.models.base import utcnow
from app.models.enums import CollectionStatus, HandoffCategory, HandoffStatus
from app.repositories.collections import HandoffRepository
from app.repositories.invoices import InvoiceRepository
from app.services import audit


class HandoffService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.repo = HandoffRepository(scope.session, scope.organization_id)

    async def list(self, *, status, offset, limit):
        return await self.repo.paginate(self.repo.search(status=status), offset, limit)

    async def get(self, handoff_id: uuid.UUID) -> HumanHandoff:
        handoff = await self.repo.get(handoff_id)
        if not handoff:
            raise NotFoundError("Handoff not found.", code="handoff_not_found")
        return handoff

    async def open_count(self) -> int:
        return await self.repo.open_count()

    async def create(
        self, conversation: Conversation, reason: str, category: HandoffCategory, summary: str | None = None
    ) -> HumanHandoff:
        """Opens a handoff for a conversation. A conversation has at most one."""
        existing = await self.repo.for_conversation(conversation.id)
        if existing:
            return existing
        handoff = self.repo.add(
            HumanHandoff(
                conversation_id=conversation.id,
                customer_id=conversation.customer_id,
                invoice_id=conversation.invoice_id,
                reason=reason.strip(),
                category=category,
                summary=summary,
            )
        )
        conversation.handoff_requested = True
        if conversation.invoice_id:
            invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(
                conversation.invoice_id
            )
            if invoice and invoice.collection_status != CollectionStatus.IN_DISPUTE:
                invoice.collection_status = CollectionStatus.HANDED_OFF
        await self.session.flush()
        audit.record(
            self.scope,
            "handoff.created",
            "human_handoff",
            handoff.id,
            f"Call with {conversation.customer.company_name} handed to the team ({category.value})",
        )
        await self.session.commit()
        return await self.repo.get(handoff.id)

    async def act(self, handoff_id: uuid.UUID, action: str, resolution_note: str | None) -> HumanHandoff:
        handoff = await self.get(handoff_id)
        user_id = self.scope.actor.user_id
        if action == "claim":
            if handoff.status != HandoffStatus.OPEN:
                raise ConflictError("This handoff has already been picked up.", code="handoff_not_open")
            handoff.status = HandoffStatus.CLAIMED
            handoff.claimed_by_user_id = user_id
            handoff.claimed_at = utcnow()
        elif action == "resolve":
            if handoff.status == HandoffStatus.RESOLVED:
                raise ConflictError("This handoff is already resolved.", code="handoff_resolved")
            handoff.status = HandoffStatus.RESOLVED
            handoff.resolved_at = utcnow()
            handoff.resolution_note = resolution_note
            if handoff.claimed_by_user_id is None:
                handoff.claimed_by_user_id = user_id
                handoff.claimed_at = utcnow()
            if handoff.invoice_id:
                invoice = await InvoiceRepository(self.session, self.scope.organization_id).get(
                    handoff.invoice_id
                )
                if invoice and invoice.collection_status == CollectionStatus.HANDED_OFF:
                    invoice.collection_status = CollectionStatus.NONE
        else:  # reopen
            handoff.status = HandoffStatus.OPEN
            handoff.claimed_by_user_id = None
            handoff.claimed_at = None
            handoff.resolved_at = None
        audit.record(
            self.scope,
            f"handoff.{action}",
            "human_handoff",
            handoff.id,
            f"Handoff for {handoff.customer.company_name}: {action}",
        )
        await self.session.commit()
        return await self.repo.get(handoff.id)
