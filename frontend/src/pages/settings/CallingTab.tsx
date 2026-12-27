import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { SwitchField } from "@/components/common/SwitchField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/useAuth";
import { cn } from "@/utils/cn";
import { toTimeInputValue } from "@/utils/dates";
import { applyFieldErrors } from "@/utils/forms";

import { callingSchema, type CallingValues } from "./settingsSchemas";
import { useUpdateOrganization } from "./useUpdateOrganization";

/** ISO weekdays, as the API stores them. */
const WEEKDAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

const FIELDS = [
  "calling_hours_start",
  "calling_hours_end",
  "calling_days",
  "ai_disclosure_text",
  "recording_consent_required",
  "transcript_retention_days",
] as const;

export function CallingTab() {
  const { organization, can } = useCurrentUser();
  const editable = can("edit_organization");
  const update = useUpdateOrganization();

  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isDirty },
  } = useForm<CallingValues>({
    resolver: zodResolver(callingSchema),
    defaultValues: {
      calling_hours_start: toTimeInputValue(organization.calling_hours_start),
      calling_hours_end: toTimeInputValue(organization.calling_hours_end),
      calling_days: organization.calling_days,
      ai_disclosure_text: organization.ai_disclosure_text,
      recording_consent_required: organization.recording_consent_required,
      transcript_retention_days:
        organization.transcript_retention_days === null ? "" : String(organization.transcript_retention_days),
    },
  });

  const onSubmit = handleSubmit((values) =>
    update.mutate(
      {
        calling_hours_start: `${values.calling_hours_start}:00`,
        calling_hours_end: `${values.calling_hours_end}:00`,
        calling_days: [...values.calling_days].sort((a, b) => a - b),
        ai_disclosure_text: values.ai_disclosure_text,
        recording_consent_required: values.recording_consent_required,
        transcript_retention_days:
          values.transcript_retention_days === "" ? null : Number(values.transcript_retention_days),
      },
      {
        onSuccess: () => reset(values),
        onError: (error) => applyFieldErrors(error, setError, FIELDS),
      },
    ),
  );

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-2xl flex-col gap-6">
      {editable ? null : <p className="text-[13px] text-zinc-600">Only admins can change calling and compliance settings.</p>}
      <FormError error={update.error} />

      <fieldset className="flex flex-col gap-4" disabled={!editable}>
        <legend className="mb-3 text-[13px] font-semibold text-zinc-900">Calling hours</legend>
        <div className="grid max-w-sm grid-cols-2 gap-3">
          <FormField label="From" htmlFor="calling_hours_start" error={errors.calling_hours_start?.message}>
            <Input id="calling_hours_start" type="time" {...register("calling_hours_start")} />
          </FormField>
          <FormField label="Until" htmlFor="calling_hours_end" error={errors.calling_hours_end?.message}>
            <Input
              id="calling_hours_end"
              type="time"
              aria-invalid={!!errors.calling_hours_end}
              {...register("calling_hours_end")}
            />
          </FormField>
        </div>
        <Controller
          control={control}
          name="calling_days"
          render={({ field }) => (
            <div>
              <p id="calling_days_label" className="text-[13px] font-medium text-zinc-800">
                Calling days
              </p>
              <div role="group" aria-labelledby="calling_days_label" className="mt-1.5 flex flex-wrap gap-1.5">
                {WEEKDAYS.map((day) => {
                  const selected = field.value.includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        field.onChange(
                          selected ? field.value.filter((value) => value !== day.value) : [...field.value, day.value],
                        )
                      }
                      className={cn(
                        "h-8 w-12 rounded-md border text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-60",
                        selected
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50",
                      )}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
              {errors.calling_days ? (
                <p role="alert" className="mt-1.5 text-xs text-red-700">
                  {errors.calling_days.message}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-zinc-500">
                  Calls outside these hours are blocked. Managers and admins can override per call.
                </p>
              )}
            </div>
          )}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-t border-zinc-200 pt-6" disabled={!editable}>
        <legend className="sr-only">Disclosure and recording</legend>
        <FormField
          label="AI disclosure"
          htmlFor="ai_disclosure_text"
          error={errors.ai_disclosure_text?.message}
          hint="The agent says this at the start of every call, before anything else."
        >
          <Textarea
            id="ai_disclosure_text"
            rows={3}
            aria-invalid={!!errors.ai_disclosure_text}
            {...register("ai_disclosure_text")}
          />
        </FormField>
        <Controller
          control={control}
          name="recording_consent_required"
          render={({ field }) => (
            <SwitchField
              id="recording_consent_required"
              label="Require recording consent"
              description="When on, transcripts are stored only for customers who have consented to recording."
              checked={field.value}
              onCheckedChange={field.onChange}
              disabled={!editable}
            />
          )}
        />
        <FormField
          label="Transcript retention (days)"
          htmlFor="transcript_retention_days"
          optional
          error={errors.transcript_retention_days?.message}
          hint="Transcripts older than this are removed. Leave blank to keep them indefinitely."
          className="max-w-xs"
        >
          <Input
            id="transcript_retention_days"
            inputMode="numeric"
            className="tabular-nums"
            aria-invalid={!!errors.transcript_retention_days}
            {...register("transcript_retention_days")}
          />
        </FormField>
      </fieldset>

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
