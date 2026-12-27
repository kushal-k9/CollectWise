import type {
  ImportResult,
  Invoice,
  InvoiceCreate,
  InvoiceListQuery,
  InvoiceUpdate,
  Page,
  Payment,
  PaymentCreate,
  UUID,
} from "@/types/api";

import { request, requestNoContent, requestText } from "./http";

export const invoicesService = {
  list: (query: InvoiceListQuery) => request<Page<Invoice>>("/invoices", { query }),
  get: (id: UUID) => request<Invoice>(`/invoices/${id}`),
  create: (body: InvoiceCreate) => request<Invoice>("/invoices", { method: "POST", body }),
  update: (id: UUID, body: InvoiceUpdate) => request<Invoice>(`/invoices/${id}`, { method: "PATCH", body }),
  remove: (id: UUID) => requestNoContent(`/invoices/${id}`, { method: "DELETE" }),

  importCsv(file: File, dryRun: boolean): Promise<ImportResult> {
    const formData = new FormData();
    formData.append("file", file);
    return request<ImportResult>("/invoices/import", { method: "POST", query: { dry_run: dryRun }, formData });
  },
  importTemplate: () => requestText("/invoices/import/template"),

  listPayments: (invoiceId: UUID) => request<Payment[]>(`/invoices/${invoiceId}/payments`),
  recordPayment: (invoiceId: UUID, body: PaymentCreate) =>
    request<Payment>(`/invoices/${invoiceId}/payments`, { method: "POST", body }),
};
