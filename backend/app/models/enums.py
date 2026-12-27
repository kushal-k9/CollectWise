from enum import StrEnum


class UserRole(StrEnum):
    ADMIN = "admin"
    FINANCE_MANAGER = "finance_manager"
    FINANCE_AGENT = "finance_agent"


class InvoiceStatus(StrEnum):
    DRAFT = "draft"
    SENT = "sent"
    PARTIALLY_PAID = "partially_paid"
    PAID = "paid"
    OVERDUE = "overdue"
    DISPUTED = "disputed"
    CANCELLED = "cancelled"


class CollectionStatus(StrEnum):
    NONE = "none"
    PROMISE_MADE = "promise_made"
    FOLLOW_UP_SCHEDULED = "follow_up_scheduled"
    IN_DISPUTE = "in_dispute"
    HANDED_OFF = "handed_off"


class PaymentMethod(StrEnum):
    BANK_TRANSFER = "bank_transfer"
    CARD = "card"
    CHEQUE = "cheque"
    CASH = "cash"
    OTHER = "other"


class PromiseStatus(StrEnum):
    OPEN = "open"
    KEPT = "kept"
    BROKEN = "broken"
    CANCELLED = "cancelled"


class RecordSource(StrEnum):
    AI_AGENT = "ai_agent"
    HUMAN = "human"
    SYSTEM = "system"


class DisputeCategory(StrEnum):
    INCORRECT_AMOUNT = "incorrect_amount"
    DUPLICATE_INVOICE = "duplicate_invoice"
    MISSING_PO = "missing_po"
    NOT_RECEIVED = "not_received"
    INCORRECT_BILLING_DETAILS = "incorrect_billing_details"
    OTHER = "other"


class DisputeStatus(StrEnum):
    OPEN = "open"
    UNDER_REVIEW = "under_review"
    RESOLVED = "resolved"
    REJECTED = "rejected"


class FollowUpStatus(StrEnum):
    SCHEDULED = "scheduled"
    DUE = "due"
    COMPLETED = "completed"
    CANCELLED = "cancelled"


class ConversationStatus(StrEnum):
    ACTIVE = "active"
    COMPLETED = "completed"
    FAILED = "failed"
    ABANDONED = "abandoned"


class CallDirection(StrEnum):
    OUTBOUND = "outbound"
    INBOUND = "inbound"


class CallChannel(StrEnum):
    BROWSER = "browser"
    PHONE = "phone"


class CallOutcome(StrEnum):
    PAYMENT_PROMISED = "payment_promised"
    DISPUTE_RAISED = "dispute_raised"
    FOLLOW_UP_SCHEDULED = "follow_up_scheduled"
    HANDED_OFF = "handed_off"
    ALREADY_PAID_CLAIMED = "already_paid_claimed"
    NO_COMMITMENT = "no_commitment"
    DO_NOT_CONTACT = "do_not_contact"
    VERIFICATION_FAILED = "verification_failed"
    TECHNICAL_FAILURE = "technical_failure"


class MessageRole(StrEnum):
    CUSTOMER = "customer"
    ASSISTANT = "assistant"
    SYSTEM = "system"


class ToolStatus(StrEnum):
    SUCCESS = "success"
    VALIDATION_ERROR = "validation_error"
    DENIED = "denied"
    NOT_FOUND = "not_found"
    ERROR = "error"


class HandoffCategory(StrEnum):
    CUSTOMER_REQUEST = "customer_request"
    DISPUTE = "dispute"
    COMPLAINT = "complaint"
    VERIFICATION_FAILED = "verification_failed"
    LOW_CONFIDENCE = "low_confidence"
    SENSITIVE_REQUEST = "sensitive_request"
    TECHNICAL_FAILURE = "technical_failure"


class HandoffStatus(StrEnum):
    OPEN = "open"
    CLAIMED = "claimed"
    RESOLVED = "resolved"
