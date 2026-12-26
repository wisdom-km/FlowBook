import { describe, expect, it } from "vitest";
import { quickRangeSelection } from "../src/index";

describe("phase 12 quick ranges", () => {
  it("walks back whole months, crosses years, and clamps short months", () => {
    expect(quickRangeSelection("2026-12-26", "1m")).toMatchObject({
      mode: "custom_range",
      year: 2026,
      month: 11,
      quarter: 4,
      startDate: "2026-11-26",
      endDate: "2026-12-26",
    });
    expect(quickRangeSelection("2026-12-26", "3m")).toMatchObject({
      startDate: "2026-09-26",
      endDate: "2026-12-26",
    });
    expect(quickRangeSelection("2026-12-26", "6m").startDate).toBe("2026-06-26");
    expect(quickRangeSelection("2026-12-26", "1y")).toMatchObject({
      year: 2025,
      month: 12,
      quarter: 4,
      startDate: "2025-12-26",
      endDate: "2026-12-26",
    });
    expect(quickRangeSelection("2026-01-15", "3m")).toMatchObject({
      year: 2025,
      month: 10,
      quarter: 4,
      startDate: "2025-10-15",
      endDate: "2026-01-15",
    });
    expect(quickRangeSelection("2026-03-31", "1m")).toMatchObject({
      startDate: "2026-02-28",
      endDate: "2026-03-31",
    });
    expect(quickRangeSelection("2024-03-31", "1m")).toMatchObject({
      startDate: "2024-02-29",
      endDate: "2024-03-31",
    });
    expect(quickRangeSelection("not-a-date", "1m")).toEqual(quickRangeSelection("2026-01-01", "1m"));
  });
});
