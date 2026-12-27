import { z } from "zod";

export const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export type LoginValues = z.infer<typeof loginSchema>;

export const PASSWORD_MIN_LENGTH = 10;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, "Use 128 characters or fewer");

export const registerSchema = z.object({
  organization_name: z.string().trim().min(2, "Enter your company name").max(200),
  full_name: z.string().trim().min(2, "Enter your name").max(200),
  email: z.email("Enter a valid email address"),
  password: passwordSchema,
  timezone: z.string().min(1, "Select a time zone"),
  default_currency: z.string().regex(/^[A-Z]{3}$/, "Select a currency"),
});

export type RegisterValues = z.infer<typeof registerSchema>;
