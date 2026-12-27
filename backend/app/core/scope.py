import uuid
from dataclasses import dataclass
from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Organization, User
from app.models.enums import RecordSource, UserRole


@dataclass(frozen=True)
class Actor:
    """Who is performing an operation: a signed-in person, the AI agent, or a scheduled job."""

    type: RecordSource
    user_id: uuid.UUID | None = None
    role: UserRole | None = None
    conversation_id: uuid.UUID | None = None
    ip_address: str | None = None

    @classmethod
    def from_user(cls, user: User, ip_address: str | None = None) -> "Actor":
        return cls(RecordSource.HUMAN, user_id=user.id, role=user.role, ip_address=ip_address)

    @classmethod
    def agent(cls, conversation_id: uuid.UUID) -> "Actor":
        return cls(RecordSource.AI_AGENT, conversation_id=conversation_id)

    @classmethod
    def system(cls) -> "Actor":
        return cls(RecordSource.SYSTEM)

    @property
    def is_manager(self) -> bool:
        return self.role in (UserRole.ADMIN, UserRole.FINANCE_MANAGER)


def local_today(timezone: str) -> date:
    return datetime.now(ZoneInfo(timezone)).date()


@dataclass
class Scope:
    """Everything a service needs: the session, the tenant, and who is acting."""

    session: AsyncSession
    organization: Organization
    actor: Actor

    @property
    def organization_id(self) -> uuid.UUID:
        return self.organization.id

    @property
    def today(self) -> date:
        return local_today(self.organization.timezone)
