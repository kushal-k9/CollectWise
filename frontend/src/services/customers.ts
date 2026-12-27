import type { Customer, CustomerCreate, CustomerListQuery, CustomerUpdate, Page, UUID } from "@/types/api";

import { request, requestNoContent } from "./http";

export const customersService = {
  list: (query: CustomerListQuery) => request<Page<Customer>>("/customers", { query }),
  get: (id: UUID) => request<Customer>(`/customers/${id}`),
  create: (body: CustomerCreate) => request<Customer>("/customers", { method: "POST", body }),
  update: (id: UUID, body: CustomerUpdate) => request<Customer>(`/customers/${id}`, { method: "PATCH", body }),
  remove: (id: UUID) => requestNoContent(`/customers/${id}`, { method: "DELETE" }),
};
