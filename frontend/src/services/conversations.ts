import type {
  Conversation,
  ConversationCreate,
  ConversationDetail,
  ConversationListQuery,
  ConversationStarted,
  ConversationTicket,
  Page,
  UUID,
} from "@/types/api";

import { request } from "./http";

export const conversationsService = {
  list: (query: ConversationListQuery) => request<Page<Conversation>>("/conversations", { query }),
  get: (id: UUID) => request<ConversationDetail>(`/conversations/${id}`),
  start: (body: ConversationCreate) => request<ConversationStarted>("/conversations", { method: "POST", body }),
  end: (id: UUID) => request<Conversation>(`/conversations/${id}/end`, { method: "POST" }),
  /** Tickets are single-use, so reconnecting to a call needs a fresh one. */
  issueTicket: (id: UUID) => request<ConversationTicket>(`/conversations/${id}/ticket`, { method: "POST" }),
};

export function voiceSocketUrl(conversationId: UUID, ticket: string): string {
  // Static hosts cannot proxy WebSockets, so a deployed build connects to the API directly.
  // Without VITE_BACKEND_URL (dev server, Docker) the socket goes through this origin's /api proxy.
  const backendUrl: string | undefined = import.meta.env.VITE_BACKEND_URL;
  const base = new URL(backendUrl || window.location.origin);
  const protocol = base.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${base.host}/api/v1/ws/voice/${conversationId}?ticket=${encodeURIComponent(ticket)}`;
}
