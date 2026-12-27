import type {
  ConversationListQuery,
  CustomerListQuery,
  DisputeListQuery,
  FollowUpListQuery,
  HandoffListQuery,
  InvoiceListQuery,
  PageQuery,
  PromiseListQuery,
  UUID,
} from "@/types/api";

/**
 * Every key starts with its resource name, so invalidating `queryKeys.invoices.all`
 * refreshes each list and detail view of that resource.
 */
export const queryKeys = {
  session: ["session"] as const,
  organization: ["organization"] as const,
  users: ["users"] as const,
  customers: {
    all: ["customers"] as const,
    list: (query: CustomerListQuery) => ["customers", "list", query] as const,
    detail: (id: UUID) => ["customers", "detail", id] as const,
  },
  invoices: {
    all: ["invoices"] as const,
    list: (query: InvoiceListQuery) => ["invoices", "list", query] as const,
    detail: (id: UUID) => ["invoices", "detail", id] as const,
    payments: (id: UUID) => ["invoices", "payments", id] as const,
  },
  promises: {
    all: ["promises"] as const,
    list: (query: PromiseListQuery) => ["promises", "list", query] as const,
  },
  disputes: {
    all: ["disputes"] as const,
    list: (query: DisputeListQuery) => ["disputes", "list", query] as const,
    detail: (id: UUID) => ["disputes", "detail", id] as const,
  },
  followUps: {
    all: ["follow-ups"] as const,
    list: (query: FollowUpListQuery) => ["follow-ups", "list", query] as const,
  },
  handoffs: {
    all: ["handoffs"] as const,
    list: (query: HandoffListQuery) => ["handoffs", "list", query] as const,
    openCount: ["handoffs", "open-count"] as const,
  },
  conversations: {
    all: ["conversations"] as const,
    list: (query: ConversationListQuery) => ["conversations", "list", query] as const,
    detail: (id: UUID) => ["conversations", "detail", id] as const,
  },
  dashboard: {
    all: ["dashboard"] as const,
    summary: ["dashboard", "summary"] as const,
    aging: ["dashboard", "aging"] as const,
    collections: (months: number) => ["dashboard", "collections", months] as const,
    activity: (limit: number) => ["dashboard", "activity", limit] as const,
  },
  analytics: {
    calls: (from: string, to: string) => ["analytics", "calls", from, to] as const,
  },
  auditLogs: {
    list: (query: PageQuery) => ["audit-logs", "list", query] as const,
  },
};
