import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile

from app.api.deps import ManagerOnly, ScopeDep
from app.core.rate_limit import rate_limit
from app.models.enums import InvoiceStatus
from app.schemas.common import Page, PageParams
from app.schemas.invoice import (
    ImportResult,
    InvoiceCreate,
    InvoiceOut,
    InvoiceUpdate,
    PaymentCreate,
    PaymentOut,
)
from app.services.csv_import import TEMPLATE, InvoiceImportService
from app.services.invoices import InvoiceService
from app.services.presenters import invoice_out

router = APIRouter(prefix="/invoices", tags=["invoices"])


@router.get("", response_model=Page[InvoiceOut])
async def list_invoices(
    scope: ScopeDep,
    paging: Annotated[PageParams, Depends()],
    search: Annotated[str | None, Query(max_length=100)] = None,
    status: InvoiceStatus | None = None,
    customer_id: uuid.UUID | None = None,
    overdue: bool | None = None,
    due_from: date | None = None,
    due_to: date | None = None,
):
    invoices, total = await InvoiceService(scope).list(
        offset=paging.offset,
        limit=paging.page_size,
        search=search,
        status=status,
        customer_id=customer_id,
        overdue=overdue,
        due_from=due_from,
        due_to=due_to,
    )
    items = [invoice_out(i, scope.today) for i in invoices]
    return Page[InvoiceOut](items=items, total=total, page=paging.page, page_size=paging.page_size)


@router.post("", response_model=InvoiceOut, status_code=201)
async def create_invoice(data: InvoiceCreate, scope: ScopeDep):
    return invoice_out(await InvoiceService(scope).create(data), scope.today)


# Declared before /{invoice_id} so "import" is not read as an id.
@router.get("/import/template")
async def import_template() -> Response:
    headers = {"Content-Disposition": 'attachment; filename="collectwise-invoice-import.csv"'}
    return Response(TEMPLATE, media_type="text/csv", headers=headers)


@router.post(
    "/import",
    response_model=ImportResult,
    dependencies=[ManagerOnly, Depends(rate_limit("csv-import", 20, 60))],
)
async def import_invoices(scope: ScopeDep, file: Annotated[UploadFile, File()], dry_run: bool = True):
    return await InvoiceImportService(scope).run(await file.read(), dry_run=dry_run)


@router.get("/{invoice_id}", response_model=InvoiceOut)
async def get_invoice(invoice_id: uuid.UUID, scope: ScopeDep):
    return invoice_out(await InvoiceService(scope).get(invoice_id), scope.today)


@router.patch("/{invoice_id}", response_model=InvoiceOut)
async def update_invoice(invoice_id: uuid.UUID, data: InvoiceUpdate, scope: ScopeDep):
    return invoice_out(await InvoiceService(scope).update(invoice_id, data), scope.today)


@router.delete("/{invoice_id}", status_code=204)
async def delete_invoice(invoice_id: uuid.UUID, scope: ScopeDep) -> None:
    await InvoiceService(scope).delete(invoice_id)


@router.get("/{invoice_id}/payments", response_model=list[PaymentOut])
async def list_payments(invoice_id: uuid.UUID, scope: ScopeDep):
    return await InvoiceService(scope).list_payments(invoice_id)


@router.post("/{invoice_id}/payments", response_model=PaymentOut, status_code=201, dependencies=[ManagerOnly])
async def record_payment(invoice_id: uuid.UUID, data: PaymentCreate, scope: ScopeDep):
    return await InvoiceService(scope).record_payment(invoice_id, data)
