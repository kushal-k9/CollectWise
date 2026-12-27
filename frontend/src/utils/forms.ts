import type { FieldValues, Path, UseFormSetError } from "react-hook-form";

import { ApiError } from "@/services/http";

/**
 * Shows the API's 422 messages under the fields they belong to. The API may report a
 * nested location such as "body.email"; the last segment is the form field name.
 */
export function applyFieldErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): void {
  if (!(error instanceof ApiError)) return;
  for (const fieldError of error.fieldErrors) {
    const name = fieldError.field.split(".").pop();
    const field = fields.find((candidate) => candidate === name);
    if (field) setError(field, { type: "server", message: fieldError.message });
  }
}

/** Empty optional inputs are sent as absent rather than as empty strings. */
export function blankToUndefined(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}
