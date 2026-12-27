import { z } from "zod";

import type { DecimalString } from "@/types/api";
import { todayISO } from "@/utils/dates";
import { compareAmounts, isPositiveAmount } from "@/utils/money";

/** Up to 12 integer digits and 2 decimals, matching NUMERIC(14, 2) on the server. */
const AMOUNT_PATTERN = /^\d{1,12}(\.\d{1,2})?$/;

export const amountSchema = z
  .string()
  .trim()
  .regex(AMOUNT_PATTERN, "Enter an amount such as 1250.00")
  // Each later check passes on input an earlier one already rejected, so a field shows one message.
  .refine((amount) => !AMOUNT_PATTERN.test(amount) || isPositiveAmount(amount), "Amount must be greater than zero");

export const dateSchema = z.iso.date("Select a date");

function isDate(value: string): boolean {
  return dateSchema.safeParse(value).success;
}

export const invoiceSchema = z
  .object({
    customer_id: z.string().min(1, "Select a customer"),
    invoice_number: z.string().trim().min(1, "Enter the invoice number").max(60, "Use 60 characters or fewer"),
    amount: amountSchema,
    currency: z.string().regex(/^[A-Z]{3}$/, "Select a currency"),
    issue_date: dateSchema,
    due_date: dateSchema,
    po_number: z.string().trim().max(60, "Use 60 characters or fewer"),
    description: z.string().trim().max(2000, "Use 2000 characters or fewer"),
    status: z.enum(["sent", "draft"]),
  })
  .refine((values) => !isDate(values.issue_date) || !isDate(values.due_date) || values.due_date >= values.issue_date, {
    path: ["due_date"],
    message: "Due date cannot be before the issue date",
  });

export type InvoiceValues = z.infer<typeof invoiceSchema>;

export const INVOICE_FIELDS = [
  "customer_id",
  "invoice_number",
  "amount",
  "currency",
  "issue_date",
  "due_date",
  "po_number",
  "description",
  "status",
] as const;

/** A payment cannot exceed what is still owed or be dated in the future. */
export function paymentSchema(outstandingBalance: DecimalString) {
  return z.object({
    amount: amountSchema.refine(
      (amount) => !AMOUNT_PATTERN.test(amount) || compareAmounts(amount, outstandingBalance) <= 0,
      "Amount is more than the outstanding balance",
    ),
    received_date: dateSchema.refine((date) => date <= todayISO(), "Date cannot be in the future"),
    method: z.enum(["bank_transfer", "card", "cheque", "cash", "other"]),
    reference: z.string().trim().max(120, "Use 120 characters or fewer"),
  });
}

export type PaymentValues = z.infer<ReturnType<typeof paymentSchema>>;

export const PAYMENT_FIELDS = ["amount", "received_date", "method", "reference"] as const;
