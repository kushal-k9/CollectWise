import type { SelectOption } from "@/components/ui/select";

const CURRENCY_CODES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "SGD", "AED", "CHF", "JPY", "NZD", "ZAR"] as const;

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });

export const CURRENCY_OPTIONS: SelectOption[] = CURRENCY_CODES.map((code) => ({
  value: code,
  label: `${code} · ${currencyNames.of(code) ?? code}`,
}));

/** Keeps a stored currency selectable even if it is not in the short list above. */
export function currencyOptionsIncluding(code: string): SelectOption[] {
  if (CURRENCY_OPTIONS.some((option) => option.value === code)) return CURRENCY_OPTIONS;
  return [{ value: code, label: code }, ...CURRENCY_OPTIONS];
}

export function timezoneOptions(current?: string): SelectOption[] {
  const zones = new Set<string>(["UTC", ...Intl.supportedValuesOf("timeZone")]);
  if (current) zones.add(current);
  return [...zones].map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));
}

export function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
