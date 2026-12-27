import { describe, expect, it } from "vitest";

import { invoiceSchema, paymentSchema, type InvoiceValues } from "./invoiceSchema";

const valid: InvoiceValues = {
  customer_id: "3f0c2c1e-8a55-4f0e-9a43-1f2f8f0a9c11",
  invoice_number: "INV-1042",
  amount: "1250.00",
  currency: "USD",
  issue_date: "2026-11-01",
  due_date: "2026-12-01",
  po_number: "",
  description: "",
  status: "sent",
};

function messagesFor(values: InvoiceValues): Record<string, string> {
  const result = invoiceSchema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join("."), issue.message]));
}

describe("invoiceSchema", () => {
  it("accepts a complete invoice and trims text fields", () => {
    const result = invoiceSchema.safeParse({ ...valid, invoice_number: "  INV-1042 ", amount: " 1250.5 " });
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ invoice_number: "INV-1042", amount: "1250.5" });
  });

  it("requires a customer and an invoice number", () => {
    const messages = messagesFor({ ...valid, customer_id: "", invoice_number: "   " });
    expect(messages.customer_id).toBe("Select a customer");
    expect(messages.invoice_number).toBe("Enter the invoice number");
  });

  it.each(["", "abc", "12.345", "1,250.00", "-5", "1e3"])("rejects the amount %j", (amount) => {
    expect(messagesFor({ ...valid, amount }).amount).toBe("Enter an amount such as 1250.00");
  });

  it("rejects a zero amount", () => {
    expect(messagesFor({ ...valid, amount: "0.00" }).amount).toBe("Amount must be greater than zero");
  });

  it("rejects a due date before the issue date", () => {
    const messages = messagesFor({ ...valid, issue_date: "2026-12-02", due_date: "2026-12-01" });
    expect(messages.due_date).toBe("Due date cannot be before the issue date");
  });

  it("allows an invoice due on the day it is issued", () => {
    expect(messagesFor({ ...valid, issue_date: "2026-12-01", due_date: "2026-12-01" })).toEqual({});
  });

  it("rejects dates that are not real calendar dates", () => {
    expect(messagesFor({ ...valid, due_date: "2026-02-30" }).due_date).toBe("Select a date");
    expect(messagesFor({ ...valid, issue_date: "" }).issue_date).toBe("Select a date");
  });
});

describe("paymentSchema", () => {
  const schema = paymentSchema("500.00");
  const payment = { amount: "500.00", received_date: "2020-01-15", method: "bank_transfer", reference: "" };

  it("accepts a payment up to the outstanding balance", () => {
    expect(schema.safeParse(payment).success).toBe(true);
    expect(schema.safeParse({ ...payment, amount: "0.01" }).success).toBe(true);
  });

  it("rejects a payment above the outstanding balance", () => {
    const result = schema.safeParse({ ...payment, amount: "500.01" });
    expect(result.error?.issues[0]?.message).toBe("Amount is more than the outstanding balance");
  });

  it("rejects a payment dated in the future", () => {
    const result = schema.safeParse({ ...payment, received_date: "2999-01-01" });
    expect(result.error?.issues[0]?.message).toBe("Date cannot be in the future");
  });

  it("rejects an unknown payment method", () => {
    expect(schema.safeParse({ ...payment, method: "barter" }).success).toBe(false);
  });
});
