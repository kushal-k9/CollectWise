import uuid
from datetime import datetime, time
from zoneinfo import available_timezones

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.models.enums import UserRole
from app.schemas.common import ORMModel


class RegisterRequest(BaseModel):
    organization_name: str = Field(min_length=2, max_length=200)
    full_name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    timezone: str = "UTC"
    default_currency: str = Field(default="USD", pattern=r"^[A-Z]{3}$")

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str) -> str:
        if value not in available_timezones():
            raise ValueError("Unknown timezone")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class OrganizationOut(ORMModel):
    id: uuid.UUID
    name: str
    timezone: str
    default_currency: str
    calling_hours_start: time
    calling_hours_end: time
    calling_days: list[int]
    transcript_retention_days: int | None
    recording_consent_required: bool
    ai_disclosure_text: str


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    timezone: str | None = None
    default_currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    calling_hours_start: time | None = None
    calling_hours_end: time | None = None
    calling_days: list[int] | None = None
    transcript_retention_days: int | None = Field(default=None, ge=1, le=3650)
    recording_consent_required: bool | None = None
    ai_disclosure_text: str | None = Field(default=None, min_length=10, max_length=500)

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str | None) -> str | None:
        if value is not None and value not in available_timezones():
            raise ValueError("Unknown timezone")
        return value

    @field_validator("calling_days")
    @classmethod
    def valid_days(cls, value: list[int] | None) -> list[int] | None:
        if value is not None and any(d < 1 or d > 7 for d in value):
            raise ValueError("Days are ISO weekdays, 1 (Monday) to 7 (Sunday)")
        return sorted(set(value)) if value is not None else None


class UserOut(ORMModel):
    id: uuid.UUID
    email: str
    full_name: str
    role: UserRole
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=200)
    password: str = Field(min_length=10, max_length=128)
    role: UserRole


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=200)
    role: UserRole | None = None
    is_active: bool | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    organization: OrganizationOut
