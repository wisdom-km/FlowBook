import { describe, expect, it } from "vitest";
import { addMinor, convertMinor, formatMinor, minorScale, type CurrencyCode } from "../src/index";

const SCALE_2: readonly CurrencyCode[] = ["CNY", "HKD", "USD", "EUR", "GBP", "SGD"];

describe("integer currency scale", () => {
  it("uses integer minor units for CNY HKD USD EUR GBP SGD and JPY (AC-02)", () => {
    expect(addMinor(10_010, 20_020)).toBe(30_030);
    expect(minorScale("JPY")).toBe(0);
    for (const currency of SCALE_2) {
      expect(minorScale(currency)).toBe(2);
      expect(formatMinor(10_010, currency)).toBe(`${currency} 100.10`);
    }
    expect(formatMinor(100, "JPY")).toBe("JPY 100");
    expect(convertMinor(100, 48_000, "JPY", "CNY")).toBe(480);
  });

  it("rounds half away from zero in integer arithmetic (AC-02)", () => {
    expect(convertMinor(1, 1_500_000, "USD", "USD")).toBe(2);
    expect(convertMinor(-1, 1_500_000, "USD", "USD")).toBe(-2);
  });
});
