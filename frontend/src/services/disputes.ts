import type { Dispute, DisputeCreate, DisputeListQuery, DisputeUpdate, Page, UUID } from "@/types/api";

import { request } from "./http";

export const disputesService = {
  list: (query: DisputeListQuery) => request<Page<Dispute>>("/disputes", { query }),
  get: (id: UUID) => request<Dispute>(`/disputes/${id}`),
  create: (body: DisputeCreate) => request<Dispute>("/disputes", { method: "POST", body }),
  update: (id: UUID, body: DisputeUpdate) => request<Dispute>(`/disputes/${id}`, { method: "PATCH", body }),
};
