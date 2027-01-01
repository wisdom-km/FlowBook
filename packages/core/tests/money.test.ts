import { describe, expect, it } from "vitest";
import {
  MoneyInputError,
  addMinor,
  formatMinor,
  formatMinorDigits,
  parseDecimalToMinor,
  subtractMinor,
} from "../src/domain/money";

describe("integer minor currency", () => {
  it("adds and subtracts fen exactly (AC-02)", () => {
    expect(addMinor(10, 20)).toBe(30);
    expect(addMinor(1, 2)).toBe(3);
    expect(subtractMinor(100, 40)).toBe(60);
    expect(subtractMinor(0, 1)).toBe(-1);
  });

  it("formats CNY HKD USD with two decimal places and JPY with none", () => {
    expect(formatMinor(1234, "CNY")).toBe("CNY 12.34");
    expect(formatMinor(5, "HKD")).toBe("HKD 0.05");
    expect(formatMinor(100, "USD")).toBe("USD 1.00");
    expect(formatMinor(0, "CNY")).toBe("CNY 0.00");
    expect(formatMinor(1500, "JPY")).toBe("JPY 1500");
    expect(formatMinor(0, "JPY")).toBe("JPY 0");
    expect(formatMinor(-1, "USD")).toBe("USD -0.01");
  });

  it("parses a decimal string into minor units without float multiplication", () => {
    expect(parseDecimalToMinor("38.50", 2)).toBe(3850);
    expect(parseDecimalToMinor("38.5", 2)).toBe(3850);
    expect(parseDecimalToMinor("38", 2)).toBe(3800);
    expect(parseDecimalToMinor("0.01", 2)).toBe(1);
    expect(parseDecimalToMinor("1500", 0)).toBe(1500);
    expect(parseDecimalToMinor("0", 0)).toBe(0);
    expect(parseDecimalToMinor("15.00", 0)).toBeNull();
    expect(parseDecimalToMinor("abc", 2)).toBeNull();
    expect(parseDecimalToMinor("", 2)).toBeNull();
    expect(formatMinorDigits(100, 0)).toBe("100");
    expect(formatMinorDigits(100, 2)).toBe("1.00");
    expect(formatMinorDigits(3850, 2)).toBe("38.50");
    expect(formatMinorDigits(0, 2)).toBe("0.00");
  });

  it("rejects float NaN Infinity and unsafe integers", () => {
    const badValues = [1.5, 0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const value of badValues) {
      expect(() => addMinor(value, 1)).toThrow(MoneyInputError);
      expect(() => subtractMinor(1, value)).toThrow(MoneyInputError);
      expect(() => formatMinor(value, "CNY")).toThrow(MoneyInputError);
    }
    expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrow(MoneyInputError);
    try {
      addMinor(1.2, 1);
    } catch (error) {
      if (!(error instanceof MoneyInputError)) {
        throw error;
      }
      expect(error.reasonCode).toBe("money_not_integer_minor");
      expect(error.message).toContain("ARCHITECTURE.md");
    }
  });
});
