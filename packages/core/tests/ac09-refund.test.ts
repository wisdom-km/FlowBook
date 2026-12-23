import { describe, expect, it } from "vitest";
import { calculateAssets, calculateHistoricalActivity, postRefund, postStandard } from "../src/index";
import { DAY, PERIOD, must, personalBook } from "./ledgerFixture";

describe("refund against an expense", () => {
  it("reduces net expense and does not create income (AC-09)", () => {
    const book = personalBook(20_000);
    must(
      postStandard(book.store, book.ctx, {
        entryId: "spend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "meal",
        categoryKind: "expense",
        categoryId: "food",
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 10_000,
      }),
    );
    must(
      postRefund(book.store, book.ctx, {
        entryId: "refund-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "aa",
        cashAccountId: "cash",
        principalAccountId: "spend",
        originalEntryId: "spend-1",
        amountMinor: 2_500,
      }),
    );
    const activity = must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD));
    const assets = must(calculateAssets(book.store, book.ctx.actor, book.ws.id));
    expect(activity.expenseMinor).toBe(10_000);
    expect(activity.netExpenseMinor).toBe(7_500);
    expect(activity.incomeMinor).toBe(0);
    expect(assets.accounts.find((row) => row.accountId === "cash")?.nativeMinor).toBe(12_500);
    expect(book.store.inspect().entries.find((entry) => entry.id === "refund-1")?.parentEntryId).toBe("spend-1");
  });
});
