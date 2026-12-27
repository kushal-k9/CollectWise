import { z } from "zod";

import { todayISO } from "@/utils/dates";

import { amountSchema, dateSchema } from "./invoiceSchema";

const futureOrToday = dateSchema.refine((date) => date === "" || date >= todayISO(), "Date cannot be in the past");

export const promiseSchema = z.object({
  promised_date: futureOrToday,
  /** Blank means the full outstanding balance. */
  promised_amount: z.union([z.literal(""), amountSchema]),
});
export type PromiseValues = z.infer<typeof promiseSchema>;

export const disputeSchema = z.object({
  category: z.enum([
    "incorrect_amount",
    "duplicate_invoice",
    "missing_po",
    "not_received",
    "incorrect_billing_details",
    "other",
  ]),
  description: z.string().trim().min(3, "Describe what the customer disputes").max(2000, "Use 2000 characters or fewer"),
});
export type DisputeValues = z.infer<typeof disputeSchema>;

export const followUpSchema = z.object({
  scheduled_for: futureOrToday,
  reason: z.string().trim().max(500, "Use 500 characters or fewer"),
});
export type FollowUpValues = z.infer<typeof followUpSchema>;
