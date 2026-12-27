import type { FollowUp, FollowUpCreate, FollowUpListQuery, FollowUpUpdate, Page, UUID } from "@/types/api";

import { request } from "./http";

export const followUpsService = {
  list: (query: FollowUpListQuery) => request<Page<FollowUp>>("/follow-ups", { query }),
  create: (body: FollowUpCreate) => request<FollowUp>("/follow-ups", { method: "POST", body }),
  update: (id: UUID, body: FollowUpUpdate) => request<FollowUp>(`/follow-ups/${id}`, { method: "PATCH", body }),
};
