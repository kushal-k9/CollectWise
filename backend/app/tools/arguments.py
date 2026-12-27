"""Argument models for the agent's tools. Everything the model sends is parsed through these."""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models.enums import CallOutcome, DisputeCategory, HandoffCategory

InvoiceNumber = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class ToolArgs(BaseModel):
    model_config = ConfigDict(extra="forbid")


class VerifyIdentityArgs(ToolArgs):
    company_name: ShortText = Field(description="Company name exactly as the customer said it.")
    postal_code: ShortText | None = Field(default=None, description="Billing postal code the customer gave.")
    invoice_number: InvoiceNumber | None = Field(
        default=None, description="An invoice number the customer gave."
    )
    contact_email: ShortText | None = Field(default=None, description="Contact email the customer gave.")


class CustomerArgs(ToolArgs):
    customer_id: uuid.UUID = Field(description="The customer_id returned by verify_customer_identity.")


class InvoiceArgs(ToolArgs):
    invoice_number: InvoiceNumber


class RecordPromiseArgs(ToolArgs):
    invoice_number: InvoiceNumber
    promised_date: date = Field(description="Date the customer will pay, as YYYY-MM-DD.")
    promised_amount: Decimal | None = Field(
        default=None,
        gt=0,
        description="Amount promised. Leave out when the customer will pay the full balance.",
    )
    customer_confirmed: bool = Field(
        default=False,
        description="False on the first call. True only after you read the details back and the customer agreed.",
    )


class CreateDisputeArgs(ToolArgs):
    invoice_number: InvoiceNumber
    dispute_category: DisputeCategory
    dispute_reason: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)
    ] = Field(description="What the customer says is wrong, in their terms.")


class ScheduleFollowUpArgs(ToolArgs):
    invoice_number: InvoiceNumber
    follow_up_date: date = Field(description="Date to follow up, as YYYY-MM-DD.")
    reason: str = Field(default="", max_length=300)


class HandoffArgs(ToolArgs):
    customer_id: uuid.UUID | None = Field(default=None, description="Leave out if identity is not verified.")
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
    category: HandoffCategory = HandoffCategory.CUSTOMER_REQUEST


class CallOutcomeArgs(ToolArgs):
    customer_id: uuid.UUID | None = None
    invoice_number: InvoiceNumber | None = None
    outcome: CallOutcome
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1200)]


def to_parameters_schema(model: type[BaseModel]) -> dict[str, Any]:
    """JSON Schema in the plain form function-calling APIs expect: no $ref, no titles, no null unions."""
    schema = model.model_json_schema()
    definitions = schema.pop("$defs", {})

    def simplify(node: Any) -> Any:
        if isinstance(node, list):
            return [simplify(item) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return simplify(definitions[node["$ref"].split("/")[-1]])
        if "anyOf" in node:
            options = [o for o in node["anyOf"] if o.get("type") != "null"]
            merged = {k: v for k, v in node.items() if k not in ("anyOf", "default")}
            return simplify({**options[0], **merged})
        return {k: simplify(v) for k, v in node.items() if k not in ("title", "default")}

    return simplify(schema)
