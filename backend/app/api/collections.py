"""Payment promises, disputes, follow-ups and the human handoff queue."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.deps import ScopeDep
from app.models.enums import DisputeStatus, FollowUpStatus, HandoffStatus, PromiseStatus
from app.schemas.collections import (
    DisputeCreate,
    DisputeOut,
    DisputeUpdate,
    FollowUpCreate,
    FollowUpOut,
    FollowUpUpdate,
    HandoffOut,
    HandoffUpdate,
    PromiseCreate,
    PromiseOut,
    PromiseUpdate,
)
from app.schemas.common import Page, PageParams
from app.services.disputes import DisputeService
from app.services.follow_ups import FollowUpService
from app.services.handoffs import HandoffService
from app.services.presenters import dispute_out, follow_up_out, handoff_out, promise_out
from app.services.promises import PromiseService

router = APIRouter(tags=["collections"])
Paging = Annotated[PageParams, Depends()]


class OpenCount(BaseModel):
    count: int


@router.get("/payment-promises", response_model=Page[PromiseOut])
async def list_promises(
    scope: ScopeDep,
    paging: Paging,
    status: PromiseStatus | None = None,
    customer_id: uuid.UUID | None = None,
    invoice_id: uuid.UUID | None = None,
):
    promises, total = await PromiseService(scope).list(
        status=status,
        customer_id=customer_id,
        invoice_id=invoice_id,
        offset=paging.offset,
        limit=paging.page_size,
    )
    items = [promise_out(p) for p in promises]
    return Page[PromiseOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("/payment-promises", response_model=PromiseOut, status_code=201)
async def create_promise(data: PromiseCreate, scope: ScopeDep):
    return promise_out(
        await PromiseService(scope).create(data.invoice_id, data.promised_date, data.promised_amount)
    )


@router.patch("/payment-promises/{promise_id}", response_model=PromiseOut)
async def update_promise(promise_id: uuid.UUID, data: PromiseUpdate, scope: ScopeDep):
    return promise_out(await PromiseService(scope).set_status(promise_id, data.status))


@router.get("/disputes", response_model=Page[DisputeOut])
async def list_disputes(
    scope: ScopeDep,
    paging: Paging,
    status: DisputeStatus | None = None,
    assigned_to: uuid.UUID | None = None,
    invoice_id: uuid.UUID | None = None,
):
    disputes, total = await DisputeService(scope).list(
        status=status,
        assigned_to=assigned_to,
        invoice_id=invoice_id,
        offset=paging.offset,
        limit=paging.page_size,
    )
    items = [dispute_out(d) for d in disputes]
    return Page[DisputeOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("/disputes", response_model=DisputeOut, status_code=201)
async def create_dispute(data: DisputeCreate, scope: ScopeDep):
    return dispute_out(await DisputeService(scope).create(data.invoice_id, data.category, data.description))


@router.get("/disputes/{dispute_id}", response_model=DisputeOut)
async def get_dispute(dispute_id: uuid.UUID, scope: ScopeDep):
    return dispute_out(await DisputeService(scope).get(dispute_id))


@router.patch("/disputes/{dispute_id}", response_model=DisputeOut)
async def update_dispute(dispute_id: uuid.UUID, data: DisputeUpdate, scope: ScopeDep):
    return dispute_out(await DisputeService(scope).update(dispute_id, data))


@router.get("/follow-ups", response_model=Page[FollowUpOut])
async def list_follow_ups(
    scope: ScopeDep, paging: Paging, status: FollowUpStatus | None = None, invoice_id: uuid.UUID | None = None
):
    follow_ups, total = await FollowUpService(scope).list(
        status=status, invoice_id=invoice_id, offset=paging.offset, limit=paging.page_size
    )
    items = [follow_up_out(f) for f in follow_ups]
    return Page[FollowUpOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("/follow-ups", response_model=FollowUpOut, status_code=201)
async def create_follow_up(data: FollowUpCreate, scope: ScopeDep):
    return follow_up_out(
        await FollowUpService(scope).create(data.invoice_id, data.scheduled_for, data.reason)
    )


@router.patch("/follow-ups/{follow_up_id}", response_model=FollowUpOut)
async def update_follow_up(follow_up_id: uuid.UUID, data: FollowUpUpdate, scope: ScopeDep):
    return follow_up_out(await FollowUpService(scope).update(follow_up_id, data))


@router.get("/handoffs", response_model=Page[HandoffOut])
async def list_handoffs(scope: ScopeDep, paging: Paging, status: HandoffStatus | None = None):
    handoffs, total = await HandoffService(scope).list(
        status=status, offset=paging.offset, limit=paging.page_size
    )
    items = [handoff_out(h) for h in handoffs]
    return Page[HandoffOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.get("/handoffs/open-count", response_model=OpenCount)
async def open_handoff_count(scope: ScopeDep):
    return OpenCount(count=await HandoffService(scope).open_count())


@router.get("/handoffs/{handoff_id}", response_model=HandoffOut)
async def get_handoff(handoff_id: uuid.UUID, scope: ScopeDep):
    return handoff_out(await HandoffService(scope).get(handoff_id))


@router.patch("/handoffs/{handoff_id}", response_model=HandoffOut)
async def update_handoff(handoff_id: uuid.UUID, data: HandoffUpdate, scope: ScopeDep):
    return handoff_out(await HandoffService(scope).act(handoff_id, data.action, data.resolution_note))
