import { z } from "zod";

import { passwordSchema } from "@/pages/auth/schemas";

export const organizationSchema = z.object({
  name: z.string().trim().min(2, "Enter the organization name").max(200, "Use 200 characters or fewer"),
  timezone: z.string().min(1, "Select a time zone"),
  default_currency: z.string().regex(/^[A-Z]{3}$/, "Select a currency"),
});
export type OrganizationValues = z.infer<typeof organizationSchema>;

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/, "Enter a time");

export const callingSchema = z
  .object({
    calling_hours_start: timeSchema,
    calling_hours_end: timeSchema,
    calling_days: z.array(z.number().int().min(1).max(7)).min(1, "Select at least one day"),
    ai_disclosure_text: z
      .string()
      .trim()
      .min(10, "Use at least 10 characters")
      .max(500, "Use 500 characters or fewer"),
    recording_consent_required: z.boolean(),
    /** Blank keeps transcripts indefinitely. */
    transcript_retention_days: z.union([
      z.literal(""),
      z
        .string()
        .regex(/^\d+$/, "Enter a whole number of days")
        .refine((days) => Number(days) >= 1 && Number(days) <= 3650, "Enter between 1 and 3650 days"),
    ]),
  })
  .refine((values) => values.calling_hours_end > values.calling_hours_start, {
    path: ["calling_hours_end"],
    message: "Must be later than the start time",
  });
export type CallingValues = z.infer<typeof callingSchema>;

export const inviteSchema = z.object({
  full_name: z.string().trim().min(2, "Enter their name").max(200, "Use 200 characters or fewer"),
  email: z.email("Enter a valid email address"),
  role: z.enum(["admin", "finance_manager", "finance_agent"]),
  password: passwordSchema,
});
export type InviteValues = z.infer<typeof inviteSchema>;
