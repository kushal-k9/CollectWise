import re
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated

from sqlalchemy import DateTime, ForeignKey, ForeignKeyConstraint, MetaData, Numeric, UniqueConstraint
from sqlalchemy import Enum as SAEnum
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

Money = Annotated[Decimal, mapped_column(Numeric(14, 2))]


def utcnow() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class IdMixin:
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)


class TimestampMixin:
    # Set in Python rather than by the server so the values are available after a
    # flush without another round trip (which async sessions cannot do implicitly).
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class TenantMixin:
    organization_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id"), index=True)


def enum_type(enum_cls: type[StrEnum]) -> SAEnum:
    """Enum stored as text with a CHECK constraint (easier to extend than a native enum)."""
    name = re.sub(r"(?<!^)(?=[A-Z])", "_", enum_cls.__name__).lower()
    return SAEnum(
        enum_cls,
        native_enum=False,
        length=40,
        create_constraint=True,
        name=name,
        values_callable=lambda e: [m.value for m in e],
    )


def tenant_parent_key() -> UniqueConstraint:
    """Lets child tables reference (organization_id, id) so a row cannot point across tenants."""
    return UniqueConstraint("organization_id", "id")


def tenant_fk(column: str, parent_table: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["organization_id", column],
        [f"{parent_table}.organization_id", f"{parent_table}.id"],
    )
