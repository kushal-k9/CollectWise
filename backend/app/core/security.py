import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings
from app.core.errors import UnauthorizedError

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def _encode(claims: dict[str, Any], lifetime: timedelta) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {**claims, "iat": now, "exp": now + lifetime, "jti": uuid.uuid4().hex}
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str, expected_type: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("Your session is invalid or has expired.", code="invalid_token") from exc
    if payload.get("typ") != expected_type:
        raise UnauthorizedError("Your session is invalid or has expired.", code="invalid_token")
    return payload


def create_access_token(user_id: uuid.UUID, organization_id: uuid.UUID, role: str) -> str:
    claims = {"sub": str(user_id), "org": str(organization_id), "role": role, "typ": "access"}
    return _encode(claims, timedelta(minutes=get_settings().access_token_minutes))


def create_voice_ticket(user_id: uuid.UUID, organization_id: uuid.UUID, conversation_id: uuid.UUID) -> str:
    """Short-lived token for opening the voice WebSocket; browsers cannot send auth headers there."""
    claims = {"sub": str(user_id), "org": str(organization_id), "cid": str(conversation_id), "typ": "voice"}
    return _encode(claims, timedelta(seconds=60))


def new_refresh_token() -> tuple[str, str]:
    """Returns (token for the client, hash for the database)."""
    token = secrets.token_urlsafe(48)
    return token, hash_refresh_token(token)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
