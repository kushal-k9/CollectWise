/**
 * Mirrors backend/app/schemas and backend/app/models/enums.py.
 * Decimals are serialized as strings, dates as YYYY-MM-DD, timestamps as ISO 8601 UTC.
 */

export type DecimalString = string;
export type ISODate = string;
export type ISODateTime = string;
export type UUID = string;

export type UserRole = "admin" | "finance_manager" | "finance_agent";

export type InvoiceStatus =
  | "draft"
  | "sent"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "disputed"
  | "cancelled";

export type CollectionStatus =
  | "none"
  | "promise_made"
  | "follow_up_scheduled"
  | "in_dispute"
  | "handed_off";

export type PaymentMethod = "bank_transfer" | "card" | "cheque" | "cash" | "other";
export type PromiseStatus = "open" | "kept" | "broken" | "cancelled";
export type RecordSource = "ai_agent" | "human" | "system";

export type DisputeCategory =
  | "incorrect_amount"
  | "duplicate_invoice"
  | "missing_po"
  | "not_received"
  | "incorrect_billing_details"
  | "other";

export type DisputeStatus = "open" | "under_review" | "resolved" | "rejected";
export type FollowUpStatus = "scheduled" | "due" | "completed" | "cancelled";
export type ConversationStatus = "active" | "completed" | "failed" | "abandoned";
export type CallDirection = "outbound" | "inbound";
export type CallChannel = "browser" | "phone";

export type CallOutcome =
  | "payment_promised"
  | "dispute_raised"
  | "follow_up_scheduled"
  | "handed_off"
  | "already_paid_claimed"
  | "no_commitment"
  | "do_not_contact"
  | "verification_failed"
  | "technical_failure";

export type MessageRole = "customer" | "assistant" | "system";
export type ToolStatus = "success" | "validation_error" | "denied" | "not_found" | "error";

export type HandoffCategory =
  | "customer_request"
  | "dispute"
  | "complaint"
  | "verification_failed"
  | "low_confidence"
  | "sensitive_request"
  | "technical_failure";

export type HandoffStatus = "open" | "claimed" | "resolved";
export type HandoffAction = "claim" | "resolve" | "reopen";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface PageQuery {
  page?: number;
  page_size?: number;
}

export interface FieldError {
  field: string;
  message: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: FieldError[] | Record<string, unknown> | null;
  };
}

/* Auth, organization, users */

export interface RegisterRequest {
  organization_name: string;
  full_name: string;
  email: string;
  password: string;
  timezone: string;
  default_currency: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface Organization {
  id: UUID;
  name: string;
  timezone: string;
  default_currency: string;
  /** HH:MM:SS */
  calling_hours_start: string;
  calling_hours_end: string;
  /** ISO weekdays, 1 (Monday) to 7 (Sunday). */
  calling_days: number[];
  transcript_retention_days: number | null;
  recording_consent_required: boolean;
  ai_disclosure_text: string;
}

export type OrganizationUpdate = Partial<Omit<Organization, "id">>;

export interface User {
  id: UUID;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  last_login_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface UserCreate {
  email: string;
  full_name: string;
  password: string;
  role: UserRole;
}

export interface UserUpdate {
  full_name?: string;
  role?: UserRole;
  is_active?: boolean;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
  organization: Organization;
}

/* Customers */

export interface Customer {
  id: UUID;
  customer_number: string;
  company_name: string;
  contact_person: string;
  email: string;
  phone: string;
  billing_address: string;
  billing_postal_code: string;
  call_consent: boolean;
  recording_consent: boolean;
  do_not_contact: boolean;
  do_not_contact_at: ISODateTime | null;
  do_not_contact_reason: string | null;
  created_at: ISODateTime;
  outstanding_balance: DecimalString;
  overdue_balance: DecimalString;
  overdue_invoice_count: number;
}

export interface CustomerCreate {
  company_name: string;
  contact_person?: string;
  email?: string | null;
  phone?: string;
  billing_address?: string;
  billing_postal_code?: string;
  call_consent?: boolean;
  recording_consent?: boolean;
  customer_number?: string | null;
}

export interface CustomerUpdate {
  company_name?: string;
  contact_person?: string;
  email?: string | null;
  phone?: string;
  billing_address?: string;
  billing_postal_code?: string;
  call_consent?: boolean;
  recording_consent?: boolean;
  do_not_contact?: boolean;
  do_not_contact_reason?: string | null;
}

export interface CustomerListQuery extends PageQuery {
  search?: string;
  has_overdue?: boolean;
  do_not_contact?: boolean;
}

/* Invoices and payments */

export interface Invoice {
  id: UUID;
  invoice_number: string;
  customer_id: UUID;
  customer_name: string;
  amount: DecimalString;
  outstanding_balance: DecimalString;
  currency: string;
  issue_date: ISODate;
  due_date: ISODate;
  status: InvoiceStatus;
  collection_status: CollectionStatus;
  description: string;
  po_number: string;
  days_overdue: number;
  created_at: ISODateTime;
}

export interface InvoiceCreate {
  customer_id: UUID;
  invoice_number: string;
  amount: DecimalString;
  currency?: string | null;
  issue_date: ISODate;
  due_date: ISODate;
  description?: string;
  po_number?: string;
  status?: Extract<InvoiceStatus, "draft" | "sent">;
}

export interface InvoiceUpdate {
  amount?: DecimalString;
  issue_date?: ISODate;
  due_date?: ISODate;
  description?: string;
  po_number?: string;
  status?: InvoiceStatus;
}

export interface InvoiceListQuery extends PageQuery {
  search?: string;
  status?: InvoiceStatus;
  customer_id?: UUID;
  overdue?: boolean;
  due_from?: ISODate;
  due_to?: ISODate;
}

export interface Payment {
  id: UUID;
  invoice_id: UUID;
  amount: DecimalString;
  received_date: ISODate;
  method: PaymentMethod;
  reference: string;
  recorded_by_user_id: UUID;
  created_at: ISODateTime;
}

export interface PaymentCreate {
  amount: DecimalString;
  received_date: ISODate;
  method: PaymentMethod;
  reference?: string;
}

export interface ImportRowError {
  row: number;
  field: string | null;
  message: string;
}

export interface ImportResult {
  dry_run: boolean;
  total_rows: number;
  imported_invoices: number;
  created_customers: number;
  failed_rows: number;
  errors: ImportRowError[];
}

/* Promises, disputes, follow-ups, handoffs */

export interface PaymentPromise {
  id: UUID;
  invoice_id: UUID;
  invoice_number: string;
  customer_id: UUID;
  customer_name: string;
  conversation_id: UUID | null;
  promised_amount: DecimalString;
  currency: string;
  promised_date: ISODate;
  status: PromiseStatus;
  source: RecordSource;
  follow_up_status: FollowUpStatus | null;
  follow_up_date: ISODate | null;
  created_at: ISODateTime;
}

export interface PromiseCreate {
  invoice_id: UUID;
  promised_date: ISODate;
  promised_amount?: DecimalString | null;
}

export interface PromiseUpdate {
  status: PromiseStatus;
}

export interface PromiseListQuery extends PageQuery {
  status?: PromiseStatus;
  customer_id?: UUID;
  invoice_id?: UUID;
}

export interface Dispute {
  id: UUID;
  invoice_id: UUID;
  invoice_number: string;
  invoice_amount: DecimalString;
  currency: string;
  customer_id: UUID;
  customer_name: string;
  conversation_id: UUID | null;
  category: DisputeCategory;
  description: string;
  status: DisputeStatus;
  source: RecordSource;
  assigned_to_user_id: UUID | null;
  assigned_to_name: string | null;
  resolution_note: string | null;
  resolved_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface DisputeCreate {
  invoice_id: UUID;
  category: DisputeCategory;
  description: string;
}

export interface DisputeUpdate {
  status?: DisputeStatus;
  assigned_to_user_id?: UUID;
  resolution_note?: string;
}

export interface DisputeListQuery extends PageQuery {
  status?: DisputeStatus;
  assigned_to?: UUID;
  invoice_id?: UUID;
}

export interface FollowUp {
  id: UUID;
  invoice_id: UUID;
  invoice_number: string;
  customer_id: UUID;
  customer_name: string;
  payment_promise_id: UUID | null;
  conversation_id: UUID | null;
  scheduled_for: ISODate;
  reason: string;
  status: FollowUpStatus;
  created_by: RecordSource;
  created_at: ISODateTime;
}

export interface FollowUpCreate {
  invoice_id: UUID;
  scheduled_for: ISODate;
  reason?: string;
}

export interface FollowUpUpdate {
  status?: FollowUpStatus;
  scheduled_for?: ISODate;
}

export interface FollowUpListQuery extends PageQuery {
  status?: FollowUpStatus;
  invoice_id?: UUID;
}

export interface Handoff {
  id: UUID;
  conversation_id: UUID;
  customer_id: UUID;
  customer_name: string;
  invoice_id: UUID | null;
  invoice_number: string | null;
  reason: string;
  category: HandoffCategory;
  summary: string | null;
  status: HandoffStatus;
  claimed_by_user_id: UUID | null;
  claimed_by_name: string | null;
  claimed_at: ISODateTime | null;
  resolved_at: ISODateTime | null;
  resolution_note: string | null;
  created_at: ISODateTime;
}

export interface HandoffUpdate {
  action: HandoffAction;
  resolution_note?: string;
}

export interface HandoffListQuery extends PageQuery {
  status?: HandoffStatus;
}

export interface OpenCount {
  count: number;
}

/* Conversations */

export interface ConversationCreate {
  customer_id: UUID;
  invoice_id?: UUID | null;
  override_calling_hours?: boolean;
}

export interface Message {
  id: UUID;
  turn_id: string;
  sequence: number;
  role: MessageRole;
  content: string;
  stt_latency_ms: number | null;
  llm_latency_ms: number | null;
  tool_latency_ms: number | null;
  tts_latency_ms: number | null;
  total_latency_ms: number | null;
  audio_available: boolean | null;
  created_at: ISODateTime;
}

export interface ToolExecution {
  id: UUID;
  turn_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  result: Record<string, unknown>;
  status: ToolStatus;
  error_code: string | null;
  latency_ms: number;
  created_at: ISODateTime;
}

export interface Conversation {
  id: UUID;
  customer_id: UUID;
  customer_name: string;
  invoice_id: UUID | null;
  invoice_number: string | null;
  direction: CallDirection;
  channel: CallChannel;
  status: ConversationStatus;
  started_at: ISODateTime;
  ended_at: ISODateTime | null;
  duration_seconds: number | null;
  identity_verified: boolean;
  outcome: CallOutcome | null;
  summary: string | null;
  handoff_requested: boolean;
  error: string | null;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
  tool_executions: ToolExecution[];
}

export interface ProviderInfo {
  llm: string;
  stt: string;
  tts: string;
}

export interface ConversationStarted {
  conversation: Conversation;
  ticket: string;
  providers: ProviderInfo;
}

export interface ConversationTicket {
  ticket: string;
}

export interface ConversationListQuery extends PageQuery {
  customer_id?: UUID;
  outcome?: CallOutcome;
}

/* Dashboard and analytics */

export interface DashboardSummary {
  currency: string;
  total_outstanding: DecimalString;
  outstanding_invoice_count: number;
  overdue_amount: DecimalString;
  overdue_invoice_count: number;
  promised_amount: DecimalString;
  open_promise_count: number;
  open_dispute_count: number;
  scheduled_follow_up_count: number;
  open_handoff_count: number;
  other_currency_invoice_count: number;
}

export interface AgingBucket {
  bucket: string;
  amount: DecimalString;
  invoice_count: number;
}

export interface CollectionPoint {
  month: string;
  invoiced: DecimalString;
  collected: DecimalString;
}

export interface ActivityItem {
  id: UUID;
  actor_type: string;
  actor_name: string | null;
  action: string;
  entity_type: string;
  entity_id: UUID | null;
  summary: string;
  created_at: ISODateTime;
}

export interface OutcomeCount {
  outcome: string;
  count: number;
}

export interface DailyCalls {
  day: ISODate;
  calls: number;
}

export interface CallAnalytics {
  total_calls: number;
  completed_calls: number;
  successful_conversations: number;
  payment_promises_recorded: number;
  disputes_detected: number;
  human_handoffs: number;
  average_call_duration_seconds: number | null;
  average_response_latency_ms: number | null;
  average_stt_latency_ms: number | null;
  average_llm_latency_ms: number | null;
  average_tool_latency_ms: number | null;
  average_tts_latency_ms: number | null;
  tool_executions: number;
  tool_success_rate: number | null;
  outcome_distribution: OutcomeCount[];
  calls_per_day: DailyCalls[];
}

/* Voice WebSocket */

export type ServerCallState = "listening" | "transcribing" | "thinking" | "speaking" | "ended";

export type VoiceServerMessage =
  | { type: "state"; value: ServerCallState }
  | { type: "transcript"; turn_id: string; text: string }
  | { type: "tool"; name: string; status: string }
  | { type: "agent_text"; turn_id: string; text: string }
  | { type: "audio"; turn_id: string; mime_type: string }
  | { type: "audio_unavailable"; turn_id: string; reason: string }
  | {
      type: "metrics";
      turn_id: string;
      stt_ms: number | null;
      llm_ms: number | null;
      tool_ms: number | null;
      tts_ms: number | null;
      total_ms: number | null;
    }
  | { type: "error"; code: string; message: string; recoverable: boolean }
  | { type: "ended"; outcome: CallOutcome | null; summary: string | null };

export type VoiceClientMessage =
  | { type: "audio"; turn_id: string; mime_type: string }
  | { type: "text"; turn_id: string; text: string }
  | { type: "stop" };
