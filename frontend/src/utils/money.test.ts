import { describe, expect, it } from "vitest";

import { amountForChart, compareAmounts, formatMoney, isPositiveAmount } from "./money";

describe("formatMoney", () => {
  it("formats a decimal string with the currency symbol and grouping", () => {
    expect(formatMoney("1250.00", "USD")).toBe("$1,250.00");
    expect(formatMoney("0", "USD")).toBe("$0.00");
    expect(formatMoney("1250.5", "EUR")).toBe("€1,250.50");
  });

  it("keeps every digit of amounts a float cannot represent", () => {
    expect(formatMoney("99999999999999.99", "USD")).toBe("$99,999,999,999,999.99");
    expect(formatMoney("0.10", "USD")).toBe("$0.10");
  });

  it("shows a placeholder for missing or malformed amounts", () => {
    expect(formatMoney(null, "USD")).toBe("—");
    expect(formatMoney(undefined, "USD")).toBe("—");
    expect(formatMoney("12,50", "USD")).toBe("—");
    expect(formatMoney("", "USD")).toBe("—");
  });

  it("falls back to plain text for an unknown currency code", () => {
    expect(formatMoney("10.00", "not-a-code")).toBe("10.00 not-a-code");
  });
});

describe("compareAmounts", () => {
  it("compares without floating point error", () => {
    expect(compareAmounts("0.30", "0.3")).toBe(0);
    expect(compareAmounts("0.1", "0.09")).toBe(1);
    expect(compareAmounts("1250.00", "1250.01")).toBe(-1);
    expect(compareAmounts("90071992547409.93", "90071992547409.92")).toBe(1);
    expect(compareAmounts("-5", "0")).toBe(-1);
  });

  it("rejects amounts that are not two-decimal money", () => {
    expect(() => compareAmounts("abc", "1")).toThrow(RangeError);
    expect(() => compareAmounts("1.005", "1")).toThrow(RangeError);
  });
});

describe("isPositiveAmount", () => {
  it("accepts only amounts above zero", () => {
    expect(isPositiveAmount("0.01")).toBe(true);
    expect(isPositiveAmount("0.00")).toBe(false);
    expect(isPositiveAmount("-1")).toBe(false);
    expect(isPositiveAmount("")).toBe(false);
  });
});

describe("amountForChart", () => {
  it("returns zero for malformed input instead of NaN", () => {
    expect(amountForChart("1250.50")).toBe(1250.5);
    expect(amountForChart("n/a")).toBe(0);
  });
});
