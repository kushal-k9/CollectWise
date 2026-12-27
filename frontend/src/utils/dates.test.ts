import { describe, expect, it } from "vitest";

import {
  daysAgoISO,
  formatClock,
  formatDate,
  formatDuration,
  formatLatency,
  formatMonth,
  toISODate,
  toTimeInputValue,
} from "./dates";

describe("formatDate", () => {
  it("formats a calendar date without shifting it across time zones", () => {
    expect(formatDate("2026-12-27")).toBe("27 Dec 2026");
    expect(formatDate("2026-01-01")).toBe("1 Jan 2026");
  });

  it("shows a placeholder for missing or malformed dates", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("27/12/2026")).toBe("—");
  });
});

describe("formatMonth", () => {
  it("formats a month key and leaves other strings alone", () => {
    expect(formatMonth("2026-07")).toBe("Jul 2026");
    expect(formatMonth("2026-07-01")).toBe("Jul 2026");
    expect(formatMonth("Q3")).toBe("Q3");
  });
});

describe("toISODate and daysAgoISO", () => {
  it("uses the local calendar date", () => {
    expect(toISODate(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("crosses month and year boundaries", () => {
    expect(daysAgoISO(29, new Date(2026, 0, 15))).toBe("2025-12-17");
    expect(daysAgoISO(0, new Date(2026, 2, 1))).toBe("2026-03-01");
  });
});

describe("durations", () => {
  it("formats call durations", () => {
    expect(formatDuration(8)).toBe("8s");
    expect(formatDuration(192)).toBe("3m 12s");
    expect(formatDuration(3720)).toBe("1h 2m");
    expect(formatDuration(null)).toBe("—");
  });

  it("formats the call timer", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(192.7)).toBe("03:12");
  });

  it("formats latency in the most readable unit", () => {
    expect(formatLatency(840)).toBe("840 ms");
    expect(formatLatency(1240)).toBe("1.2 s");
    expect(formatLatency(null)).toBe("—");
  });
});

describe("toTimeInputValue", () => {
  it("drops seconds from an API time", () => {
    expect(toTimeInputValue("09:00:00")).toBe("09:00");
  });
});
