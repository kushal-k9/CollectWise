import re
import uuid
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ConflictError, NotFoundError, UnauthorizedError, ValidationFailedError
from app.core.scope import Actor, Scope
from app.core.security import (
    create_access_token,
    hash_password,
    hash_refresh_token,
    new_refresh_token,
    verify_password,
)
from app.models import Organization, RefreshToken, User
from app.models.base import utcnow
from app.models.enums import UserRole
from app.schemas.auth import OrganizationUpdate, RegisterRequest, UserCreate, UserUpdate
from app.services import audit

# Verified against when the email is unknown, so both paths take the same time.
_DUMMY_HASH = hash_password("timing-equaliser-not-a-real-password")


class AuthService:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def register(self, data: RegisterRequest) -> tuple[User, Organization]:
        email = data.email.lower()
        if await self._user_by_email(email):
            raise ConflictError("An account with this email already exists.", code="email_taken")

        organization = Organization(
            name=data.organization_name.strip(),
            slug=await self._unique_slug(data.organization_name),
            timezone=data.timezone,
            default_currency=data.default_currency,
        )
        self.session.add(organization)
        await self.session.flush()
        user = User(
            organization_id=organization.id,
            email=email,
            full_name=data.full_name.strip(),
            password_hash=hash_password(data.password),
            role=UserRole.ADMIN,
            last_login_at=utcnow(),
        )
        self.session.add(user)
        await self.session.flush()
        audit.record(
            Scope(self.session, organization, Actor.from_user(user)),
            "organization.created",
            "organization",
            organization.id,
            f"{organization.name} was created",
        )
        await self.session.commit()
        return user, organization

    async def login(self, email: str, password: str) -> tuple[User, Organization]:
        user = await self._user_by_email(email.lower())
        valid = verify_password(password, user.password_hash if user else _DUMMY_HASH)
        if not user or not valid or not user.is_active:
            raise UnauthorizedError("Incorrect email or password.", code="invalid_credentials")
        user.last_login_at = utcnow()
        organization = await self.session.get(Organization, user.organization_id)
        await self.session.commit()
        return user, organization

    async def issue_tokens(self, user: User) -> tuple[str, str]:
        """Returns (access token, refresh token)."""
        token, token_hash = new_refresh_token()
        expires = utcnow() + timedelta(days=get_settings().refresh_token_days)
        self.session.add(RefreshToken(user_id=user.id, token_hash=token_hash, expires_at=expires))
        await self.session.commit()
        return create_access_token(user.id, user.organization_id, user.role.value), token

    async def rotate(self, refresh_token: str | None) -> tuple[User, Organization]:
        """Validates a refresh token and revokes it; the caller issues the replacement."""
        invalid = UnauthorizedError("Please sign in again.", code="invalid_refresh_token")
        if not refresh_token:
            raise invalid
        stored = (
            await self.session.execute(
                select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(refresh_token))
            )
        ).scalar_one_or_none()
        if not stored:
            raise invalid
        if stored.revoked_at is not None:
            # A revoked token being presented again suggests it was copied. End every session.
            await self._revoke_all(stored.user_id)
            await self.session.commit()
            raise invalid
        user = await self.session.get(User, stored.user_id)
        if stored.expires_at < utcnow() or not user or not user.is_active:
            raise invalid
        stored.revoked_at = utcnow()
        organization = await self.session.get(Organization, user.organization_id)
        return user, organization

    async def logout(self, refresh_token: str | None) -> None:
        if not refresh_token:
            return
        await self.session.execute(
            update(RefreshToken)
            .where(
                RefreshToken.token_hash == hash_refresh_token(refresh_token),
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=utcnow())
        )
        await self.session.commit()

    async def _revoke_all(self, user_id: uuid.UUID) -> None:
        await self.session.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )

    async def _user_by_email(self, email: str) -> User | None:
        return (await self.session.execute(select(User).where(User.email == email))).scalar_one_or_none()

    async def _unique_slug(self, name: str) -> str:
        base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "org"
        slug = base
        while (await self.session.execute(select(Organization.id).where(Organization.slug == slug))).first():
            slug = f"{base}-{uuid.uuid4().hex[:6]}"
        return slug


class OrganizationService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session

    async def update(self, data: OrganizationUpdate) -> Organization:
        organization = self.scope.organization
        changes = data.model_dump(exclude_unset=True)
        start = changes.get("calling_hours_start", organization.calling_hours_start)
        end = changes.get("calling_hours_end", organization.calling_hours_end)
        if start >= end:
            raise ValidationFailedError("Calling hours must end after they start.")
        for field, value in changes.items():
            setattr(organization, field, value)
        audit.record(
            self.scope,
            "organization.updated",
            "organization",
            organization.id,
            "Organization settings were updated",
            {"fields": sorted(changes)},
        )
        await self.session.commit()
        return organization

    async def list_users(self) -> list[User]:
        stmt = select(User).where(User.organization_id == self.scope.organization_id).order_by(User.full_name)
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_user(self, user_id: uuid.UUID) -> User:
        stmt = select(User).where(User.organization_id == self.scope.organization_id, User.id == user_id)
        user = (await self.session.execute(stmt)).scalar_one_or_none()
        if not user:
            raise NotFoundError("User not found.", code="user_not_found")
        return user

    async def create_user(self, data: UserCreate) -> User:
        email = data.email.lower()
        if (await self.session.execute(select(User.id).where(User.email == email))).first():
            raise ConflictError("An account with this email already exists.", code="email_taken")
        user = User(
            organization_id=self.scope.organization_id,
            email=email,
            full_name=data.full_name.strip(),
            password_hash=hash_password(data.password),
            role=data.role,
        )
        self.session.add(user)
        await self.session.flush()
        audit.record(
            self.scope, "user.created", "user", user.id, f"{user.full_name} was added as {user.role.value}"
        )
        await self.session.commit()
        return user

    async def update_user(self, user_id: uuid.UUID, data: UserUpdate) -> User:
        user = await self.get_user(user_id)
        changes = data.model_dump(exclude_unset=True)
        demoting = changes.get("role", user.role) != UserRole.ADMIN or changes.get("is_active") is False
        if user.role == UserRole.ADMIN and demoting and await self._active_admin_count() <= 1:
            raise ConflictError("An organization needs at least one active admin.", code="last_admin")
        for field, value in changes.items():
            setattr(user, field, value)
        if changes.get("is_active") is False:
            await self.session.execute(
                update(RefreshToken)
                .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
                .values(revoked_at=utcnow())
            )
        recorded = {k: (v.value if hasattr(v, "value") else v) for k, v in changes.items()}
        audit.record(self.scope, "user.updated", "user", user.id, f"{user.full_name} was updated", recorded)
        await self.session.commit()
        return user

    async def _active_admin_count(self) -> int:
        stmt = select(User.id).where(
            User.organization_id == self.scope.organization_id,
            User.role == UserRole.ADMIN,
            User.is_active.is_(True),
        )
        return len((await self.session.execute(stmt)).all())
