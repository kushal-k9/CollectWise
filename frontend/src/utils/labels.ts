import type {
  ActivityItem,
  CallOutcome,
  CollectionStatus,
  ConversationStatus,
  DisputeCategory,
  DisputeStatus,
  FollowUpStatus,
  HandoffCategory,
  HandoffStatus,
  InvoiceStatus,
  PaymentMethod,
  PromiseStatus,
  RecordSource,
  ToolStatus,
  UserRole,
} from "@/types/api";

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  finance_manager: "Finance manager",
  finance_agent: "Finance agent",
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_paid: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
  disputed: "Disputed",
  cancelled: "Cancelled",
};

export const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  none: "None",
  promise_made: "Promise made",
  follow_up_scheduled: "Follow-up scheduled",
  in_dispute: "In dispute",
  handed_off: "Handed off",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: "Bank transfer",
  card: "Card",
  cheque: "Cheque",
  cash: "Cash",
  other: "Other",
};

export const PROMISE_STATUS_LABELS: Record<PromiseStatus, string> = {
  open: "Open",
  kept: "Kept",
  broken: "Broken",
  cancelled: "Cancelled",
};

export const DISPUTE_STATUS_LABELS: Record<DisputeStatus, string> = {
  open: "Open",
  under_review: "Under review",
  resolved: "Resolved",
  rejected: "Rejected",
};

export const DISPUTE_CATEGORY_LABELS: Record<DisputeCategory, string> = {
  incorrect_amount: "Incorrect amount",
  duplicate_invoice: "Duplicate invoice",
  missing_po: "Missing PO",
  not_received: "Goods or services not received",
  incorrect_billing_details: "Incorrect billing details",
  other: "Other",
};

export const FOLLOW_UP_STATUS_LABELS: Record<FollowUpStatus, string> = {
  scheduled: "Scheduled",
  due: "Due",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const HANDOFF_STATUS_LABELS: Record<HandoffStatus, string> = {
  open: "Open",
  claimed: "Claimed",
  resolved: "Resolved",
};

export const HANDOFF_CATEGORY_LABELS: Record<HandoffCategory, string> = {
  customer_request: "Customer request",
  dispute: "Dispute",
  complaint: "Complaint",
  verification_failed: "Verification failed",
  low_confidence: "Low confidence",
  sensitive_request: "Sensitive request",
  technical_failure: "Technical failure",
};

export const CALL_OUTCOME_LABELS: Record<CallOutcome, string> = {
  payment_promised: "Payment promised",
  dispute_raised: "Dispute raised",
  follow_up_scheduled: "Follow-up scheduled",
  handed_off: "Handed off",
  already_paid_claimed: "Customer says paid",
  no_commitment: "No commitment",
  do_not_contact: "Do not contact",
  verification_failed: "Verification failed",
  technical_failure: "Technical failure",
};

export const CONVERSATION_STATUS_LABELS: Record<ConversationStatus, string> = {
  active: "In progress",
  completed: "Completed",
  failed: "Failed",
  abandoned: "Abandoned",
};

export const TOOL_STATUS_LABELS: Record<ToolStatus, string> = {
  success: "Success",
  validation_error: "Validation error",
  denied: "Denied",
  not_found: "Not found",
  error: "Error",
};

export const RECORD_SOURCE_LABELS: Record<RecordSource, string> = {
  ai_agent: "Voice agent",
  human: "Staff",
  system: "System",
};

/** What a tool did, phrased as a past-tense line for the transcript. */
const TOOL_ACTIVITY_LABELS: Record<string, string> = {
  verify_customer_identity: "Checked customer identity",
  get_customer_details: "Looked up customer details",
  get_overdue_invoices: "Looked up overdue invoices",
  get_invoice_details: "Looked up invoice details",
  get_customer_payment_history: "Looked up payment history",
  record_payment_promise: "Recorded payment promise",
  create_invoice_dispute: "Opened a dispute",
  schedule_follow_up: "Scheduled a follow-up",
  request_human_handoff: "Requested a handoff to staff",
  record_call_outcome: "Recorded call outcome",
};

/** Turns snake_case identifiers the UI has no label for into readable text. */
export function humanize(value: string): string {
  const words = value.replace(/[_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function labelFor<K extends string>(labels: Record<K, string>, value: string): string {
  return value in labels ? labels[value as K] : humanize(value);
}

export function toolActivityLabel(toolName: string): string {
  return TOOL_ACTIVITY_LABELS[toolName] ?? humanize(toolName);
}

/** Who made a change: the named user, or the kind of actor when there is no user. */
export function actorLabel(item: Pick<ActivityItem, "actor_name" | "actor_type">): string {
  return item.actor_name ?? labelFor(RECORD_SOURCE_LABELS, item.actor_type);
}
