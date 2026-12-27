import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Link } from "react-router-dom";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";
import { applyFieldErrors } from "@/utils/forms";
import { browserTimezone, CURRENCY_OPTIONS, timezoneOptions } from "@/utils/options";

import { PASSWORD_MIN_LENGTH, registerSchema, type RegisterValues } from "./schemas";

const FIELDS = ["organization_name", "full_name", "email", "password", "timezone", "default_currency"] as const;

export function RegisterPage() {
  const { register: registerOrganization } = useAuth();
  const [submitError, setSubmitError] = useState<unknown>(null);
  const timezones = useMemo(() => timezoneOptions(browserTimezone()), []);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      organization_name: "",
      full_name: "",
      email: "",
      password: "",
      timezone: browserTimezone(),
      default_currency: "USD",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setSubmitError(null);
    try {
      await registerOrganization(values);
    } catch (error) {
      applyFieldErrors(error, setError, FIELDS);
      setSubmitError(error);
    }
  });

  return (
    <>
      <h1 className="text-base font-semibold text-zinc-900">Create an organization</h1>
      <p className="mt-1 text-[13px] text-zinc-600">You will be its first admin and can invite colleagues afterwards.</p>

      <form onSubmit={onSubmit} noValidate className="mt-5 flex flex-col gap-4">
        <FormError error={submitError} />
        <FormField label="Company name" htmlFor="organization_name" error={errors.organization_name?.message}>
          <Input
            id="organization_name"
            autoComplete="organization"
            aria-invalid={!!errors.organization_name}
            {...register("organization_name")}
          />
        </FormField>
        <FormField label="Your name" htmlFor="full_name" error={errors.full_name?.message}>
          <Input id="full_name" autoComplete="name" aria-invalid={!!errors.full_name} {...register("full_name")} />
        </FormField>
        <FormField label="Work email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
        </FormField>
        <FormField
          label="Password"
          htmlFor="password"
          error={errors.password?.message}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        >
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...register("password")}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Time zone" htmlFor="timezone" error={errors.timezone?.message}>
            <Controller
              control={control}
              name="timezone"
              render={({ field }) => (
                <Select id="timezone" value={field.value} onValueChange={field.onChange} options={timezones} />
              )}
            />
          </FormField>
          <FormField label="Currency" htmlFor="default_currency" error={errors.default_currency?.message}>
            <Controller
              control={control}
              name="default_currency"
              render={({ field }) => (
                <Select
                  id="default_currency"
                  value={field.value}
                  onValueChange={field.onChange}
                  options={CURRENCY_OPTIONS}
                />
              )}
            />
          </FormField>
        </div>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? "Creating…" : "Create organization"}
        </Button>
      </form>

      <p className="mt-5 text-[13px] text-zinc-600">
        Already have an account?{" "}
        <Link to="/login" className="font-medium text-zinc-900 underline underline-offset-2">
          Sign in
        </Link>
      </p>
    </>
  );
}
