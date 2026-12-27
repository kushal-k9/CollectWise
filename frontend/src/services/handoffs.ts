import type { Handoff, HandoffListQuery, HandoffUpdate, OpenCount, Page, UUID } from "@/types/api";

import { request } from "./http";

export const handoffsService = {
  list: (query: HandoffListQuery) => request<Page<Handoff>>("/handoffs", { query }),
  openCount: () => request<OpenCount>("/handoffs/open-count"),
  update: (id: UUID, body: HandoffUpdate) => request<Handoff>(`/handoffs/${id}`, { method: "PATCH", body }),
};
