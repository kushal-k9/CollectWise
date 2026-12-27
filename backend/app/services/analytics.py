"""Call analytics, aggregated from stored conversations, messages and tool executions."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import case, func, select, text

from app.core.scope import Scope
from app.models import (
    Conversation,
    ConversationMessage,
    HumanHandoff,
    InvoiceDispute,
    PaymentPromise,
    ToolExecution,
)
from app.models.enums import CallOutcome, ConversationStatus, MessageRole, RecordSource, ToolStatus
from app.schemas.dashboard import CallAnalytics, DailyCalls, OutcomeCount

# A conversation counts as successful when it ended with a recorded result or a clean no-commitment,
# rather than failing, being abandoned, or needing a person to take over.
SUCCESSFUL_OUTCOMES = (
    CallOutcome.PAYMENT_PROMISED,
    CallOutcome.DISPUTE_RAISED,
    CallOutcome.FOLLOW_UP_SCHEDULED,
    CallOutcome.ALREADY_PAID_CLAIMED,
    CallOutcome.NO_COMMITMENT,
    CallOutcome.DO_NOT_CONTACT,
)


class AnalyticsService:
    def __init__(self, scope: Scope):
        self.scope = scope
        self.session = scope.session
        self.org_id = scope.organization_id

    async def calls(self, start: date, end: date) -> CallAnalytics:
        zone = ZoneInfo(self.scope.organization.timezone)
        since = datetime.combine(start, time.min, zone)
        until = datetime.combine(end + timedelta(days=1), time.min, zone)
        in_range = (
            Conversation.organization_id == self.org_id,
            Conversation.started_at >= since,
            Conversation.started_at < until,
        )
        conversation_ids = select(Conversation.id).where(*in_range)

        duration = func.extract("epoch", Conversation.ended_at - Conversation.started_at)
        totals = (
            await self.session.execute(
                select(
                    func.count(),
                    func.coalesce(
                        func.sum(case((Conversation.status == ConversationStatus.COMPLETED, 1), else_=0)), 0
                    ),
                    func.coalesce(
                        func.sum(
                            case(
                                (
                                    (Conversation.status == ConversationStatus.COMPLETED)
                                    & Conversation.outcome.in_(SUCCESSFUL_OUTCOMES),
                                    1,
                                ),
                                else_=0,
                            )
                        ),
                        0,
                    ),
                    func.avg(case((Conversation.status == ConversationStatus.COMPLETED, duration))),
                ).where(*in_range)
            )
        ).one()

        latency = (
            await self.session.execute(
                select(
                    func.avg(ConversationMessage.total_latency_ms),
                    func.avg(ConversationMessage.stt_latency_ms),
                    func.avg(ConversationMessage.llm_latency_ms),
                    func.avg(ConversationMessage.tool_latency_ms),
                    func.avg(ConversationMessage.tts_latency_ms),
                ).where(
                    ConversationMessage.conversation_id.in_(conversation_ids),
                    ConversationMessage.role == MessageRole.ASSISTANT,
                    ConversationMessage.total_latency_ms.is_not(None),
                )
            )
        ).one()

        tools = (
            await self.session.execute(
                select(
                    func.count(),
                    func.coalesce(
                        func.sum(case((ToolExecution.status == ToolStatus.SUCCESS, 1), else_=0)), 0
                    ),
                ).where(ToolExecution.conversation_id.in_(conversation_ids))
            )
        ).one()

        outcomes = (
            await self.session.execute(
                select(Conversation.outcome, func.count())
                .where(*in_range, Conversation.outcome.is_not(None))
                .group_by(Conversation.outcome)
                .order_by(func.count().desc())
            )
        ).all()

        day = func.to_char(
            func.timezone(self.scope.organization.timezone, Conversation.started_at), "YYYY-MM-DD"
        )
        per_day = (
            await self.session.execute(
                select(day, func.count()).where(*in_range).group_by(text("1")).order_by(text("1"))
            )
        ).all()

        return CallAnalytics(
            total_calls=int(totals[0]),
            completed_calls=int(totals[1]),
            successful_conversations=int(totals[2]),
            average_call_duration_seconds=_number(totals[3]),
            payment_promises_recorded=await self._from_calls(PaymentPromise, conversation_ids),
            disputes_detected=await self._from_calls(InvoiceDispute, conversation_ids),
            human_handoffs=await self._from_calls(HumanHandoff, conversation_ids),
            average_response_latency_ms=_number(latency[0]),
            average_stt_latency_ms=_number(latency[1]),
            average_llm_latency_ms=_number(latency[2]),
            average_tool_latency_ms=_number(latency[3]),
            average_tts_latency_ms=_number(latency[4]),
            tool_executions=int(tools[0]),
            tool_success_rate=round(int(tools[1]) / int(tools[0]), 4) if tools[0] else None,
            outcome_distribution=[
                OutcomeCount(outcome=o.value if hasattr(o, "value") else str(o), count=int(c))
                for o, c in outcomes
            ],
            calls_per_day=_every_day(start, end, {d: int(c) for d, c in per_day}),
        )

    async def _from_calls(self, model, conversation_ids) -> int:
        stmt = select(func.count()).where(
            model.organization_id == self.org_id, model.conversation_id.in_(conversation_ids)
        )
        if hasattr(model, "source"):
            stmt = stmt.where(model.source == RecordSource.AI_AGENT)
        return (await self.session.execute(stmt)).scalar_one()


def _every_day(start: date, end: date, counts: dict[str, int]) -> list[DailyCalls]:
    """One point per day in the range, so a chart shows quiet days as zero rather than skipping them."""
    days = [(start + timedelta(days=offset)).isoformat() for offset in range((end - start).days + 1)]
    return [DailyCalls(day=day, calls=counts.get(day, 0)) for day in days]


def _number(value) -> float | None:
    return round(float(value), 1) if value is not None else None
