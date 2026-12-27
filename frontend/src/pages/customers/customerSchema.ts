import { z } from "zod";

export const customerSchema = z.object({
  company_name: z.string().trim().min(1, "Enter the company name").max(200, "Use 200 characters or fewer"),
  customer_number: z.string().trim().max(40, "Use 40 characters or fewer"),
  contact_person: z.string().trim().max(200, "Use 200 characters or fewer"),
  email: z.union([z.literal(""), z.email("Enter a valid email address")]),
  phone: z.string().trim().max(40, "Use 40 characters or fewer"),
  billing_address: z.string().trim().max(1000, "Use 1000 characters or fewer"),
  billing_postal_code: z.string().trim().max(20, "Use 20 characters or fewer"),
  call_consent: z.boolean(),
  recording_consent: z.boolean(),
});

export type CustomerValues = z.infer<typeof customerSchema>;

export const CUSTOMER_FIELDS = [
  "company_name",
  "customer_number",
  "contact_person",
  "email",
  "phone",
  "billing_address",
  "billing_postal_code",
] as const;
