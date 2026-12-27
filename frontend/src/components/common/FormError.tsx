import { errorMessage } from "@/services/http";

/** The message for a failed submission that is not tied to one field. */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
      {errorMessage(error)}
    </p>
  );
}
