import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import ManagerOnly, ScopeDep
from app.schemas.common import Page, PageParams
from app.schemas.customer import CustomerCreate, CustomerOut, CustomerUpdate
from app.services.customers import CustomerService
from app.services.presenters import customer_out

router = APIRouter(prefix="/customers", tags=["customers"])


@router.get("", response_model=Page[CustomerOut])
async def list_customers(
    scope: ScopeDep,
    paging: Annotated[PageParams, Depends()],
    search: Annotated[str | None, Query(max_length=100)] = None,
    has_overdue: bool | None = None,
    do_not_contact: bool | None = None,
):
    items, total = await CustomerService(scope).list(
        search=search,
        has_overdue=has_overdue,
        do_not_contact=do_not_contact,
        offset=paging.offset,
        limit=paging.page_size,
    )
    return Page[CustomerOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("", response_model=CustomerOut, status_code=201)
async def create_customer(data: CustomerCreate, scope: ScopeDep):
    return customer_out(await CustomerService(scope).create(data))


@router.get("/{customer_id}", response_model=CustomerOut)
async def get_customer(customer_id: uuid.UUID, scope: ScopeDep):
    return await CustomerService(scope).get_out(customer_id)


@router.patch("/{customer_id}", response_model=CustomerOut)
async def update_customer(customer_id: uuid.UUID, data: CustomerUpdate, scope: ScopeDep):
    service = CustomerService(scope)
    await service.update(customer_id, data)
    return await service.get_out(customer_id)


@router.delete("/{customer_id}", status_code=204, dependencies=[ManagerOnly])
async def delete_customer(customer_id: uuid.UUID, scope: ScopeDep) -> None:
    await CustomerService(scope).delete(customer_id)
