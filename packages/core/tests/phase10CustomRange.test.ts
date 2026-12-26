import { describe, expect, it } from "vitest";
import {
  monthRangeSelection,
  normalizeCustomRange,
  tryNormalizeCustomRange,
  personalPeriodShortTitle,
  personalPeriodTitle,
  summarizePersonalPeriod,
  type PeriodFlow,
} from "../src/index";

function flow(patch: Partial<PeriodFlow> & { readonly txDate: string; readonly entryKind: PeriodFlow["entryKind"]; readonly debitBaseMinor: number }): PeriodFlow {
  return {
    accrualPeriod: patch.txDate.slice(0, 7),
    approvalStatus: "posted",
    source: null,
    categoryId: "food",
    categoryKind: "expense",
    ...patch,
  };
}

const RANGE = {
  mode: "custom_range" as const,
  year: 2026,
  month: 1,
  quarter: 1,
  startDate: "2026-12-05",
  endDate: "2026-01-30",
};

describe("phase 10 custom date ranges", () => {
  it("keeps inclusive day bounds and swaps an inverted range", () => {
    expect(normalizeCustomRange("2026-12-05", "2026-01-30")).toEqual({
      startDate: "2026-01-30",
      endDate: "2026-12-05",
    });
    expect(() => normalizeCustomRange("2026-02-29", "2026-03-01")).toThrow(/invalid date range/);
    expect(normalizeCustomRange("2024-02-29", "2024-02-28").startDate).toBe("2024-02-28");
    const summary = summarizePersonalPeriod([
      flow({ txDate: "2026-01-29", entryKind: "standard", debitBaseMinor: 1_000 }),
      flow({ txDate: "2026-01-30", entryKind: "standard", debitBaseMinor: 200 }),
      flow({ txDate: "2026-06-01", entryKind: "standard", debitBaseMinor: 300 }),
      flow({ txDate: "2026-12-05", entryKind: "standard", categoryId: "transit", debitBaseMinor: 400 }),
      flow({ txDate: "2026-12-06", entryKind: "standard", debitBaseMinor: 1_100 }),
      flow({ txDate: "2026-03-02", entryKind: "void", debitBaseMinor: 900 }),
      flow({ txDate: "2026-03-03", entryKind: "transfer", categoryKind: null, debitBaseMinor: 800 }),
      flow({ txDate: "2026-03-04", entryKind: "lending", categoryKind: null, debitBaseMinor: 700 }),
      flow({ txDate: "2026-03-05", entryKind: "borrowing", categoryKind: null, debitBaseMinor: 600 }),
      flow({ txDate: "2026-03-06", entryKind: "standard", source: "bad_debt", debitBaseMinor: 500 }),
      flow({ txDate: "2026-04-01", entryKind: "refund", debitBaseMinor: 50 }),
    ], RANGE);
    expect(summary.expenseMinor).toBe(900);
    expect(summary.netExpenseMinor).toBe(850);
    expect(summary.incomeMinor).toBe(0);
    expect(summary.categories.map((row) => [row.categoryId, row.amountMinor])).toEqual([
      ["food", 450],
      ["transit", 400],
    ]);
  });

  it("covers a cross-year month span through the real last day of February", () => {
    const selection = monthRangeSelection(2025, 11, 2026, 2);
    expect(selection).toMatchObject({
      mode: "custom_range",
      startDate: "2025-11-01",
      endDate: "2026-02-28",
    });
    const summary = summarizePersonalPeriod([
      flow({ txDate: "2025-10-31", entryKind: "standard", debitBaseMinor: 10 }),
      flow({ txDate: "2025-11-01", entryKind: "standard", debitBaseMinor: 20 }),
      flow({ txDate: "2026-02-28", entryKind: "standard", debitBaseMinor: 30 }),
      flow({ txDate: "2026-03-01", entryKind: "standard", debitBaseMinor: 40 }),
    ], selection);
    expect(summary.expenseMinor).toBe(50);
    expect(personalPeriodTitle(selection)).toBe("2025年11月 – 2026年2月");
    expect(personalPeriodTitle(monthRangeSelection(2026, 1, 2026, 6))).toBe("2026年1月 – 6月");
    expect(personalPeriodTitle(monthRangeSelection(2026, 12, 2026, 12))).toBe("2026年12月");
    expect(personalPeriodShortTitle(monthRangeSelection(2026, 12, 2026, 12))).toBe("2026年12月");
    const exact = { ...RANGE, startDate: "2026-01-30", endDate: "2026-12-05" };
    expect(personalPeriodTitle(exact)).toBe("2026.01.30 – 2026.12.05");
    expect(personalPeriodShortTitle(exact)).toBe("自定义区间");
  });

  it("falls back to the accrual month when a flow has no transaction date", () => {
    const selection = {
      mode: "custom_range" as const,
      year: 2026,
      month: 6,
      quarter: 2,
      startDate: "2026-06-15",
      endDate: "2026-06-20",
    };
    const summary = summarizePersonalPeriod([
      { accrualPeriod: "2026-06", entryKind: "standard", approvalStatus: "posted", source: null, categoryId: "food", categoryKind: "expense", debitBaseMinor: 80 },
      flow({ txDate: "2026-06-15", entryKind: "standard", debitBaseMinor: 15 }),
    ], selection);
    expect(summary.expenseMinor).toBe(15);
  });

  it("returns null for an illegal day and keeps both months when the span is reversed", () => {
    expect(tryNormalizeCustomRange("2026-02-29", "2026-03-01")).toBeNull();
    const selection = monthRangeSelection(2026, 6, 2026, 2);
    expect(selection.startDate).toBe("2026-02-01");
    expect(selection.endDate).toBe("2026-06-30");
    expect(personalPeriodTitle(selection)).toBe("2026年2月 – 6月");
  });
});
