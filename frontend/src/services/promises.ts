import type { Page, PaymentPromise, PromiseCreate, PromiseListQuery, PromiseUpdate, UUID } from "@/types/api";

import { request } from "./http";

export const promisesService = {
  list: (query: PromiseListQuery) => request<Page<PaymentPromise>>("/payment-promises", { query }),
  create: (body: PromiseCreate) => request<PaymentPromise>("/payment-promises", { method: "POST", body }),
  update: (id: UUID, body: PromiseUpdate) =>
    request<PaymentPromise>(`/payment-promises/${id}`, { method: "PATCH", body }),
};
