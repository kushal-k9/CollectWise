import uuid
from collections.abc import Sequence
from typing import Any, Generic, TypeVar

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.base import Base

M = TypeVar("M", bound=Base)


class TenantRepository(Generic[M]):
    """Data access bound to one organization.

    The organization is fixed at construction and applied to every statement built
    through `query()`, so callers cannot run an unscoped query by accident.
    """

    model: type[M]

    def __init__(self, session: AsyncSession, organization_id: uuid.UUID):
        self.session = session
        self.organization_id = organization_id

    def query(self) -> Select[tuple[M]]:
        return select(self.model).where(self.model.organization_id == self.organization_id)  # type: ignore[attr-defined]

    async def get(self, entity_id: uuid.UUID, *, for_update: bool = False) -> M | None:
        stmt = self.query().where(self.model.id == entity_id)  # type: ignore[attr-defined]
        if for_update:
            stmt = stmt.with_for_update(of=self.model)
        # populate_existing so relationships are loaded even for objects created in this session.
        result = await self.session.execute(stmt.execution_options(populate_existing=True))
        return result.unique().scalar_one_or_none()

    async def all(self, stmt: Select[tuple[M]]) -> Sequence[M]:
        result = await self.session.execute(stmt.execution_options(populate_existing=True))
        return result.unique().scalars().all()

    async def first(self, stmt: Select[tuple[M]]) -> M | None:
        result = await self.session.execute(stmt.limit(1).execution_options(populate_existing=True))
        return result.unique().scalars().first()

    async def count(self, stmt: Select[Any]) -> int:
        counted = select(func.count()).select_from(stmt.order_by(None).subquery())
        return (await self.session.execute(counted)).scalar_one()

    async def paginate(self, stmt: Select[tuple[M]], offset: int, limit: int) -> tuple[Sequence[M], int]:
        total = await self.count(stmt)
        items = await self.all(stmt.offset(offset).limit(limit))
        return items, total

    def add(self, entity: M) -> M:
        entity.organization_id = self.organization_id  # type: ignore[attr-defined]
        self.session.add(entity)
        return entity
