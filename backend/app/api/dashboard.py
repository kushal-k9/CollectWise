from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.api.deps import AdminOnly, ScopeDep
from app.core.errors import ValidationFailedError
from app.schemas.common import Page, PageParams
from app.schemas.dashboard import ActivityItem, AgingBucket, CallAnalytics, CollectionPoint, DashboardSummary
from app.services.analytics import AnalyticsService
from app.services.dashboard import DashboardService

router = APIRouter(tags=["dashboard"])


@router.get("/dashboard/summary", response_model=DashboardSummary)
async def summary(scope: ScopeDep):
    return await DashboardService(scope).summary()


@router.get("/dashboard/aging", response_model=list[AgingBucket])
async def aging(scope: ScopeDep):
    return await DashboardService(scope).aging()


@router.get("/dashboard/collections", response_model=list[CollectionPoint])
async def collections(scope: ScopeDep, months: Annotated[int, Query(ge=1, le=24)] = 6):
    return await DashboardService(scope).collections(months)


@router.get("/dashboard/activity", response_model=list[ActivityItem])
async def activity(scope: ScopeDep, limit: Annotated[int, Query(ge=1, le=50)] = 15):
    return await DashboardService(scope).activity(limit)


@router.get("/analytics/calls", response_model=CallAnalytics)
async def call_analytics(
    scope: ScopeDep,
    start: Annotated[date | None, Query(alias="from")] = None,
    end: Annotated[date | None, Query(alias="to")] = None,
):
    end = end or scope.today
    start = start or end - timedelta(days=29)
    if start > end:
        raise ValidationFailedError("The start date must be on or before the end date.")
    if (end - start).days > 366:
        raise ValidationFailedError("Choose a range of one year or less.")
    return await AnalyticsService(scope).calls(start, end)


@router.get("/audit-logs", response_model=Page[ActivityItem], dependencies=[AdminOnly])
async def audit_logs(scope: ScopeDep, paging: Annotated[PageParams, Depends()]):
    items, total = await DashboardService(scope).audit_page(paging.offset, paging.page_size)
    return Page[ActivityItem](items=items, total=total, page=paging.page, page_size=paging.page_size)
