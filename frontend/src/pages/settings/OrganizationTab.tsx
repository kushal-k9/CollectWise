import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useCurrentUser } from "@/hooks/useAuth";
import { applyFieldErrors } from "@/utils/forms";
import { currencyOptionsIncluding, timezoneOptions } from "@/utils/options";

import { organizationSchema, type OrganizationValues } from "./settingsSchemas";
import { useUpdateOrganization } from "./useUpdateOrganization";

export function OrganizationTab() {
  const { organization, can } = useCurrentUser();
  const editable = can("edit_organization");
  const timezones = useMemo(() => timezoneOptions(organization.timezone), [organization.timezone]);
  const update = useUpdateOrganization();

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<OrganizationValues>({
    resolver: zodResolver(organizationSchema),
    defaultValues: {
      name: organization.name,
      timezone: organization.timezone,
      default_currency: organization.default_currency,
    },
  });

  const onSubmit = handleSubmit((values) =>
    update.mutate(values, {
      onSuccess: () => reset(values),
      onError: (error) => applyFieldErrors(error, setError, ["name", "timezone", "default_currency"]),
    }),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-lg flex-col gap-4">
      {editable ? null : <p className="text-[13px] text-zinc-600">Only admins can change organization settings.</p>}
      <FormError error={update.error} />
      <FormField label="Organization name" htmlFor="org_name" error={errors.name?.message}>
        <Input id="org_name" disabled={!editable} aria-invalid={!!errors.name} {...register("name")} />
      </FormField>
      <FormField
        label="Time zone"
        htmlFor="org_timezone"
        error={errors.timezone?.message}
        hint="Calling hours and due dates are evaluated in this time zone."
      >
        <Controller
          control={control}
          name="timezone"
          render={({ field }) => (
            <Select
              id="org_timezone"
              value={field.value}
              onValueChange={field.onChange}
              options={timezones}
              disabled={!editable}
            />
          )}
        />
      </FormField>
      <FormField
        label="Default currency"
        htmlFor="org_currency"
        error={errors.default_currency?.message}
        hint="Used for new invoices and for dashboard totals."
      >
        <Controller
          control={control}
          name="default_currency"
          render={({ field }) => (
            <Select
              id="org_currency"
              value={field.value}
              onValueChange={field.onChange}
              options={currencyOptionsIncluding(field.value)}
              disabled={!editable}
            />
          )}
        />
      </FormField>
      {editable ? (
        <div>
          <Button type="submit" variant="primary" disabled={!isDirty || update.isPending}>
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
