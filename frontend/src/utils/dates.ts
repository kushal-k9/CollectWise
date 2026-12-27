import type { ISODate, ISODateTime } from "@/types/api";

const LOCALE = "en-GB";
const PLACEHOLDER = "—";

const dateFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short", year: "numeric" });
const shortDateFormat = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });
const monthFormat = new Intl.DateTimeFormat(LOCALE, { month: "short", year: "numeric" });
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Parses YYYY-MM-DD as a local calendar date so it does not shift across time zones. */
function parseISODate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDate(value: ISODate | null | undefined): string {
  const date = value ? parseISODate(value) : null;
  return date ? dateFormat.format(date) : PLACEHOLDER;
}

export function formatShortDate(value: ISODate): string {
  const date = parseISODate(value);
  return date ? shortDateFormat.format(date) : value;
}

/** Formats a YYYY-MM month key; anything else is returned unchanged. */
export function formatMonth(value: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match) return value;
  return monthFormat.format(new Date(Number(match[1]), Number(match[2]) - 1, 1));
}

export function formatDateTime(value: ISODateTime | null | undefined): string {
  if (!value) return PLACEHOLDER;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return PLACEHOLDER;
  return dateTimeFormat.format(date);
}

export function toISODate(date: Date): ISODate {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO(): ISODate {
  return toISODate(new Date());
}

export function daysAgoISO(days: number, from: Date = new Date()): ISODate {
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() - days);
  return toISODate(date);
}

/** 192 -> "3m 12s" */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || seconds < 0) return PLACEHOLDER;
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${rest}s`;
  return `${rest}s`;
}

/** 192 -> "03:12", for the live call timer. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

/** 840 -> "840 ms", 1240 -> "1.2 s" */
export function formatLatency(ms: number | null | undefined): string {
  if (ms == null) return PLACEHOLDER;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/** "09:00:00" -> "09:00", the value an <input type="time"> expects. */
export function toTimeInputValue(value: string): string {
  return value.slice(0, 5);
}
