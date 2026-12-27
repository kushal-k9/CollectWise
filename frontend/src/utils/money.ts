import type { DecimalString } from "@/types/api";

const DECIMAL_PATTERN = /^-?\d+(\.\d+)?$/;
const LOCALE = "en-US";
const PLACEHOLDER = "—";

type NumericString = `${number}`;

const formatters = new Map<string, Intl.NumberFormat>();

function formatterFor(currency: string, compact: boolean): Intl.NumberFormat {
  const key = `${currency}:${compact ? "compact" : "full"}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(LOCALE, {
      style: "currency",
      currency,
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : {}),
    });
    formatters.set(key, formatter);
  }
  return formatter;
}

export function isDecimalString(value: string): boolean {
  return DECIMAL_PATTERN.test(value);
}

/**
 * Formats a decimal string for display. The string is handed to Intl as-is, so the
 * amount never passes through a binary float.
 */
export function formatMoney(amount: DecimalString | null | undefined, currency: string): string {
  if (amount == null || !isDecimalString(amount)) return PLACEHOLDER;
  try {
    return formatterFor(currency, false).format(amount as NumericString);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** Short form for chart axes, e.g. $12.5K. */
export function formatMoneyCompact(amount: number, currency: string): string {
  try {
    return formatterFor(currency, true).format(amount);
  } catch {
    return String(amount);
  }
}

/** Converts a decimal string to integer minor units (two decimal places) for exact comparison. */
function toMinorUnits(value: DecimalString): bigint {
  if (!isDecimalString(value)) throw new RangeError(`Not a decimal amount: ${value}`);
  const negative = value.startsWith("-");
  const [whole = "0", fraction = ""] = value.replace("-", "").split(".");
  if (/[1-9]/.test(fraction.slice(2))) {
    throw new RangeError(`More than two decimal places: ${value}`);
  }
  const units = BigInt(whole) * 100n + BigInt(fraction.slice(0, 2).padEnd(2, "0"));
  return negative ? -units : units;
}

/** Returns -1, 0 or 1 without converting either amount to a float. */
export function compareAmounts(a: DecimalString, b: DecimalString): -1 | 0 | 1 {
  const left = toMinorUnits(a);
  const right = toMinorUnits(b);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function isPositiveAmount(value: DecimalString): boolean {
  return isDecimalString(value) && !value.startsWith("-") && /[1-9]/.test(value);
}

/**
 * Chart geometry needs a number. This is the only place an amount becomes a float,
 * and the result must not be used for arithmetic or shown as text.
 */
export function amountForChart(value: DecimalString): number {
  return isDecimalString(value) ? Number(value) : 0;
}
