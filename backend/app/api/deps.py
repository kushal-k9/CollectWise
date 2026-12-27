import uuid
from collections.abc import Callable
from typing import Annotated

import structlog
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_session
from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.scope import Actor, Scope
from app.core.security import decode_token
from app.models import Organization, User
from app.models.enums import UserRole

_bearer = HTTPBearer(auto_error=False)

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def get_current_user(
    session: SessionDep,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    if credentials is None:
        raise UnauthorizedError("Sign in to continue.", code="not_authenticated")
    payload = decode_token(credentials.credentials, "access")
    user = await session.get(User, uuid.UUID(payload["sub"]))
    # The organization in the token must still be the user's, and the account must still be active.
    if not user or not user.is_active or str(user.organization_id) != payload.get("org"):
        raise UnauthorizedError("Your session is no longer valid.", code="invalid_token")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_scope(request: Request, session: SessionDep, user: CurrentUser) -> Scope:
    organization = await session.get(Organization, user.organization_id)
    ip_address = request.client.host if request.client else None
    structlog.contextvars.bind_contextvars(organization_id=str(organization.id), user_id=str(user.id))
    return Scope(session, organization, Actor.from_user(user, ip_address))


ScopeDep = Annotated[Scope, Depends(get_scope)]


def require_roles(*roles: UserRole) -> Callable[[User], None]:
    def check(user: CurrentUser) -> None:
        if user.role not in roles:
            raise ForbiddenError("Your role does not allow this action.")

    return check


ManagerOnly = Depends(require_roles(UserRole.ADMIN, UserRole.FINANCE_MANAGER))
AdminOnly = Depends(require_roles(UserRole.ADMIN))
