import uuid
from typing import Any

from app.core.scope import Scope
from app.models import AuditLog


def record(
    scope: Scope,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None,
    summary: str,
    changes: dict[str, Any] | None = None,
) -> None:
    """Adds an audit entry to the current transaction. The caller commits."""
    scope.session.add(
        AuditLog(
            organization_id=scope.organization_id,
            actor_type=scope.actor.type.value,
            actor_user_id=scope.actor.user_id,
            conversation_id=scope.actor.conversation_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            summary=summary,
            changes=changes or {},
            ip_address=scope.actor.ip_address,
        )
    )
