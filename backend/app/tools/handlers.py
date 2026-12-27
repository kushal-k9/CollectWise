"""Implementations of the ten agent tools. Each one calls services; none touches SQL."""

import re
from decimal import ROUND_HALF_UP, Decimal

from app.agents.state import MAX_VERIFICATION_ATTEMPTS, PendingPromise
from app.core.errors import NotFoundError
from app.models import Invoice
from app.models.enums import CallOutcome, HandoffCategory, InvoiceStatus
from app.repositories.collections import DisputeRepository, PromiseRepository
from app.repositories.invoices import InvoiceRepository, PaymentRepository
from app.services.customers import CustomerService
from app.services.disputes import DisputeService
from app.services.follow_ups import FollowUpService
from app.services.handoffs import HandoffService
from app.services.presenters import days_overdue
from app.services.promises import PromiseService
from app.tools.arguments import (
    CallOutcomeArgs,
    CreateDisputeArgs,
    CustomerArgs,
    HandoffArgs,
    InvoiceArgs,
    RecordPromiseArgs,
    ScheduleFollowUpArgs,
    VerifyIdentityArgs,
)
from app.tools.registry import Tool, ToolContext, ToolDenied, ToolRegistry, ToolResult

_COMPANY_SUFFIXES = {
    "inc",
    "incorporated",
    "llc",
    "ltd",
    "limited",
    "corp",
    "corporation",
    "co",
    "company",
    "gmbh",
    "plc",
    "pvt",
    "the",
}
_HIDDEN_FROM_CUSTOMERS = (InvoiceStatus.DRAFT, InvoiceStatus.CANCELLED)


def _normalize_company(name: str) -> str:
    words = re.sub(r"[^a-z0-9 ]", " ", name.lower().replace("&", " and ")).split()
    return "".join(w for w in words if w not in _COMPANY_SUFFIXES)


def _alnum(value: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", value.upper())


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value)


async def _customer_invoices(ctx: ToolContext) -> list[Invoice]:
    repo = InvoiceRepository(ctx.scope.session, ctx.scope.organization_id)
    stmt = repo.query().where(
        Invoice.customer_id == ctx.conversation.customer_id, Invoice.status.notin_(_HIDDEN_FROM_CUSTOMERS)
    )
    return list(await repo.all(stmt))


def _match_invoice(invoices: list[Invoice], spoken: str) -> Invoice | None:
    """Finds the customer's invoice from a number as it was heard: 'INV 1042', 'inv-1042' or just '1042'."""
    wanted = _alnum(spoken)
    for invoice in invoices:
        if _alnum(invoice.invoice_number) == wanted:
            return invoice
    digits = _digits(spoken)
    if digits:
        by_digits = [i for i in invoices if _digits(i.invoice_number) == digits]
        if len(by_digits) == 1:
            return by_digits[0]
    return None


async def _own_invoice(ctx: ToolContext, invoice_number: str) -> Invoice:
    """Loads an invoice only if it belongs to the customer on this call.

    The same error is raised whether the invoice does not exist or belongs to someone
    else, so the tool cannot be used to find out which numbers exist.
    """
    invoice = _match_invoice(await _customer_invoices(ctx), invoice_number)
    if invoice is None:
        raise NotFoundError(
            f"No invoice {invoice_number} was found for this customer.", code="invoice_not_found"
        )
    return invoice


def _require_own_customer(ctx: ToolContext, customer_id) -> None:
    if customer_id != ctx.conversation.customer_id:
        raise ToolDenied("customer_mismatch", "That customer_id is not the customer on this call.")


def _invoice_view(ctx: ToolContext, invoice: Invoice) -> dict:
    return {
        "invoice_number": invoice.invoice_number,
        "amount": str(invoice.amount),
        "outstanding_balance": str(invoice.outstanding_balance),
        "currency": invoice.currency,
        "issue_date": invoice.issue_date.isoformat(),
        "due_date": invoice.due_date.isoformat(),
        "days_overdue": days_overdue(invoice, ctx.scope.today),
        "status": invoice.status.value,
        "collection_status": invoice.collection_status.value,
        "description": invoice.description,
        "po_number": invoice.po_number,
    }


async def verify_customer_identity(ctx: ToolContext, args: VerifyIdentityArgs) -> ToolResult:
    state, customer = ctx.state, ctx.customer
    if state.identity_verified:
        return ToolResult(
            {"verified": True, "customer_id": str(customer.id), "company_name": customer.company_name}
        )
    if state.verification_locked:
        raise ToolDenied(
            "verification_locked", "Verification failed too many times. A team member will follow up."
        )
    if not (args.postal_code or args.invoice_number or args.contact_email):
        raise ToolDenied(
            "second_factor_missing",
            "Ask for one more detail: the billing postal code, an invoice number, or the contact email.",
        )

    company_ok = _normalize_company(args.company_name) == _normalize_company(customer.company_name)
    factor_ok = False
    if args.postal_code and customer.billing_postal_code:
        factor_ok = _alnum(args.postal_code) == _alnum(customer.billing_postal_code)
    if not factor_ok and args.invoice_number:
        factor_ok = _match_invoice(await _customer_invoices(ctx), args.invoice_number) is not None
    if not factor_ok and args.contact_email and customer.email:
        factor_ok = args.contact_email.strip().lower() == customer.email.lower()

    if company_ok and factor_ok:
        state.identity_verified = True
        return ToolResult(
            {
                "verified": True,
                "customer_id": str(customer.id),
                "company_name": customer.company_name,
                "contact_person": customer.contact_person,
            }
        )

    state.verification_attempts += 1
    remaining = MAX_VERIFICATION_ATTEMPTS - state.verification_attempts
    data = {
        "verified": False,
        "attempts_remaining": remaining,
        # Deliberately silent about which detail did not match.
        "message": "The details did not match our records.",
    }
    if remaining <= 0:
        await HandoffService(ctx.scope).create(
            ctx.conversation,
            "Identity could not be verified after three attempts.",
            HandoffCategory.VERIFICATION_FAILED,
        )
        state.handoff_requested = True
        data["message"] = (
            "Verification failed. Tell the customer a team member will contact them, and end the call."
        )
        data["handoff_created"] = True
    return ToolResult(data)


async def get_customer_details(ctx: ToolContext, args: CustomerArgs) -> ToolResult:
    _require_own_customer(ctx, args.customer_id)
    customer = ctx.customer
    # Address, email and phone are left out: the agent has no reason to say them aloud.
    return ToolResult(
        {
            "customer_id": str(customer.id),
            "company_name": customer.company_name,
            "contact_person": customer.contact_person,
            "do_not_contact": customer.do_not_contact,
        }
    )


async def get_overdue_invoices(ctx: ToolContext, args: CustomerArgs) -> ToolResult:
    _require_own_customer(ctx, args.customer_id)
    repo = InvoiceRepository(ctx.scope.session, ctx.scope.organization_id)
    invoices = await repo.overdue_for_customer(ctx.conversation.customer_id, ctx.scope.today)
    total = sum((i.outstanding_balance for i in invoices), Decimal("0"))
    return ToolResult(
        {
            "overdue_invoice_count": len(invoices),
            "total_overdue": str(total),
            "invoices": [_invoice_view(ctx, i) for i in invoices],
        }
    )


async def get_invoice_details(ctx: ToolContext, args: InvoiceArgs) -> ToolResult:
    invoice = await _own_invoice(ctx, args.invoice_number)
    org_id = ctx.scope.organization_id
    promise = await PromiseRepository(ctx.scope.session, org_id).open_for_invoice(invoice.id)
    dispute = await DisputeRepository(ctx.scope.session, org_id).active_for_invoice(invoice.id)
    data = _invoice_view(ctx, invoice)
    data["open_promise"] = (
        {"promised_date": promise.promised_date.isoformat(), "promised_amount": str(promise.promised_amount)}
        if promise
        else None
    )
    data["open_dispute"] = (
        {"category": dispute.category.value, "status": dispute.status.value} if dispute else None
    )
    return ToolResult(data)


async def get_customer_payment_history(ctx: ToolContext, args: CustomerArgs) -> ToolResult:
    _require_own_customer(ctx, args.customer_id)
    payments = await PaymentRepository(ctx.scope.session, ctx.scope.organization_id).recent_for_customer(
        ctx.conversation.customer_id
    )
    return ToolResult(
        {
            "note": "These are payments the finance team has verified and recorded.",
            "payments": [
                {
                    "invoice_number": number,
                    "amount": str(payment.amount),
                    "received_date": payment.received_date.isoformat(),
                    "method": payment.method.value,
                }
                for payment, number in payments
            ],
        }
    )


async def record_payment_promise(ctx: ToolContext, args: RecordPromiseArgs) -> ToolResult:
    invoice = await _own_invoice(ctx, args.invoice_number)
    service = PromiseService(ctx.scope)
    requested = (
        args.promised_amount.quantize(Decimal("0.01"), ROUND_HALF_UP) if args.promised_amount else None
    )
    amount = service.validate(invoice, args.promised_date, requested)
    proposal = PendingPromise(
        invoice_number=invoice.invoice_number,
        promised_date=args.promised_date,
        promised_amount=amount,
        proposed_in_turn=ctx.turn_id,
    )
    details = {
        "invoice_number": invoice.invoice_number,
        "promised_amount": str(amount),
        "currency": invoice.currency,
        "promised_date": args.promised_date.isoformat(),
        "promised_weekday": args.promised_date.strftime("%A"),
    }

    pending = ctx.state.pending_promise
    same_details = pending is not None and (
        pending.invoice_number,
        pending.promised_date,
        pending.promised_amount,
    ) == (proposal.invoice_number, proposal.promised_date, proposal.promised_amount)
    # The customer has to have spoken since the details were read back.
    confirmed = args.customer_confirmed and same_details and pending.proposed_in_turn != ctx.turn_id

    if not confirmed:
        ctx.state.pending_promise = proposal
        instruction = (
            "Read these details back to the customer and ask them to confirm. Nothing is recorded yet."
        )
        if args.customer_confirmed:
            instruction = (
                "Not recorded: the customer has not confirmed these exact details yet. "
                "Read them back, wait for a clear yes, then call again with customer_confirmed=true."
            )
        return ToolResult(
            {"recorded": False, "awaiting_confirmation": True, **details, "instruction": instruction}
        )

    promise = await service.create_for(invoice, args.promised_date, amount)
    ctx.state.pending_promise = None
    follow_up = max(promise.follow_ups, key=lambda f: f.created_at, default=None)
    return ToolResult(
        {
            "recorded": True,
            **details,
            "follow_up_date": follow_up.scheduled_for.isoformat() if follow_up else None,
            "note": "The invoice is not marked paid; the team will check when the payment arrives.",
        },
        committed=True,
    )


async def create_invoice_dispute(ctx: ToolContext, args: CreateDisputeArgs) -> ToolResult:
    invoice = await _own_invoice(ctx, args.invoice_number)
    dispute = await DisputeService(ctx.scope).create_for(invoice, args.dispute_category, args.dispute_reason)
    ctx.state.pending_promise = None
    return ToolResult(
        {
            "recorded": True,
            "invoice_number": invoice.invoice_number,
            "dispute_category": dispute.category.value,
            "dispute_status": dispute.status.value,
            "note": "The finance team will review this dispute. Do not ask for payment on this invoice.",
        },
        committed=True,
    )


async def schedule_follow_up(ctx: ToolContext, args: ScheduleFollowUpArgs) -> ToolResult:
    invoice = await _own_invoice(ctx, args.invoice_number)
    follow_up = await FollowUpService(ctx.scope).create_for(invoice, args.follow_up_date, args.reason)
    return ToolResult(
        {
            "recorded": True,
            "invoice_number": invoice.invoice_number,
            "follow_up_date": follow_up.scheduled_for.isoformat(),
        },
        committed=True,
    )


async def request_human_handoff(ctx: ToolContext, args: HandoffArgs) -> ToolResult:
    if args.customer_id is not None and ctx.state.identity_verified:
        _require_own_customer(ctx, args.customer_id)
    handoff = await HandoffService(ctx.scope).create(ctx.conversation, args.reason, args.category)
    ctx.state.handoff_requested = True
    ctx.state.pending_promise = None
    return ToolResult(
        {
            "recorded": True,
            "handoff_status": handoff.status.value,
            "note": "Tell the customer a member of the finance team will contact them. Take no further collection steps.",
        },
        committed=True,
    )


async def record_call_outcome(ctx: ToolContext, args: CallOutcomeArgs) -> ToolResult:
    conversation = ctx.conversation
    if args.invoice_number and ctx.state.identity_verified and conversation.invoice_id is None:
        invoice = _match_invoice(await _customer_invoices(ctx), args.invoice_number)
        if invoice:
            conversation.invoice_id = invoice.id
    conversation.outcome = args.outcome
    conversation.summary = args.summary
    if args.outcome == CallOutcome.DO_NOT_CONTACT and not ctx.customer.do_not_contact:
        # Applied at once rather than queued for review: the cost of delay would fall on the customer.
        CustomerService(ctx.scope).set_do_not_contact(ctx.customer, True, "Requested during an AI call")
        ctx.state.opt_out_recorded = True
        ctx.state.pending_promise = None
    return ToolResult({"recorded": True, "outcome": args.outcome.value}, committed=True)


def build_registry() -> ToolRegistry:
    registry = ToolRegistry()
    for tool in (
        Tool(
            "verify_customer_identity",
            "Check the details the customer gave against the account this call was placed to. "
            "Needs the company name and one of: billing postal code, an invoice number, contact email.",
            VerifyIdentityArgs,
            verify_customer_identity,
            requires_verification=False,
        ),
        Tool(
            "get_customer_details",
            "Basic details of the verified customer.",
            CustomerArgs,
            get_customer_details,
        ),
        Tool(
            "get_overdue_invoices",
            "List the verified customer's overdue invoices with amounts and due dates.",
            CustomerArgs,
            get_overdue_invoices,
        ),
        Tool(
            "get_invoice_details",
            "Details of one invoice belonging to the verified customer.",
            InvoiceArgs,
            get_invoice_details,
        ),
        Tool(
            "get_customer_payment_history",
            "Recent verified payments from this customer.",
            CustomerArgs,
            get_customer_payment_history,
        ),
        Tool(
            "record_payment_promise",
            "Record the customer's commitment to pay an invoice by a date. Two steps: call with "
            "customer_confirmed=false to validate and get the details to read back, then, after the customer "
            "confirms, call again with the same details and customer_confirmed=true.",
            RecordPromiseArgs,
            record_payment_promise,
            collection_action=True,
        ),
        Tool(
            "create_invoice_dispute",
            "Record that the customer disputes an invoice, for review by the finance team.",
            CreateDisputeArgs,
            create_invoice_dispute,
        ),
        Tool(
            "schedule_follow_up",
            "Schedule a later follow-up on an invoice.",
            ScheduleFollowUpArgs,
            schedule_follow_up,
            collection_action=True,
        ),
        Tool(
            "request_human_handoff",
            "Hand the conversation to the finance team: the customer asked for a person, is upset, "
            "wants something you cannot do, or you are unsure.",
            HandoffArgs,
            request_human_handoff,
            requires_verification=False,
        ),
        Tool(
            "record_call_outcome",
            "Record the result of the call with a short factual summary. Use outcome do_not_contact "
            "when the customer asks not to be contacted again; this takes effect immediately.",
            CallOutcomeArgs,
            record_call_outcome,
            requires_verification=False,
        ),
    ):
        registry.register(tool)
    return registry


REGISTRY = build_registry()
