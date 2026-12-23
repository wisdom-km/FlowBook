import { describe, expect, it } from "vitest";
import {
  calculateAssets,
  calculateHistoricalActivity,
  postBadDebt,
  postLending,
  postRepayment,
} from "../src/index";
import { DAY, PERIOD, code, must, personalBook } from "./ledgerFixture";

function native(book: ReturnType<typeof personalBook>, accountId: string): number {
  const row = must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).accounts.find((item) => item.accountId === accountId);
  if (!row) {
    throw new Error(accountId);
  }
  return row.nativeMinor;
}

describe("lending and borrowing", () => {
  it("keeps lending and borrowing out of expense and income (AC-07)", () => {
    const book = personalBook();
    const before = must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).netWorthMinor;
    must(
      postLending(book.store, book.ctx, {
        entryId: "lend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "lend",
        kind: "lending",
        cashAccountId: "cash",
        principalAccountId: "recv",
        amountMinor: 100_000,
      }),
    );
    must(
      postLending(book.store, book.ctx, {
        entryId: "borrow-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "borrow",
        kind: "borrowing",
        cashAccountId: "cash",
        principalAccountId: "loan",
        amountMinor: 50_000,
      }),
    );
    const activity = must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD));
    expect(activity.expenseMinor).toBe(0);
    expect(activity.incomeMinor).toBe(0);
    expect(must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).netWorthMinor).toBe(before);
    expect(native(book, "recv")).toBe(100_000);
    expect(native(book, "loan")).toBe(50_000);
  });

  it("applies a partial repayment and writes off the remainder (AC-07)", () => {
    const book = personalBook();
    must(
      postLending(book.store, book.ctx, {
        entryId: "lend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "lend",
        kind: "lending",
        cashAccountId: "cash",
        principalAccountId: "recv",
        amountMinor: 100_000,
      }),
    );
    const worthAfterLend = must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).netWorthMinor;
    must(
      postRepayment(book.store, book.ctx, {
        entryId: "repay-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "repay",
        cashAccountId: "cash",
        principalAccountId: "recv",
        originalEntryId: "lend-1",
        linkId: "link-1",
        amountMinor: 40_000,
      }),
    );
    expect(native(book, "recv")).toBe(60_000);
    expect(must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).netWorthMinor).toBe(worthAfterLend);
    must(
      postBadDebt(book.store, book.ctx, {
        entryId: "bad-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "bad",
        receivableAccountId: "recv",
        sinkAccountId: "bad",
        originalEntryId: "lend-1",
        linkId: "link-bad",
        amountMinor: 60_000,
      }),
    );
    expect(native(book, "recv")).toBe(0);
    expect(must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).netWorthMinor).toBe(worthAfterLend - 60_000);
    const activity = must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD));
    expect(activity.expenseMinor).toBe(0);
    expect(activity.incomeMinor).toBe(0);
  });

  it("rejects a repayment above the open balance (AC-07)", () => {
    const book = personalBook();
    must(
      postLending(book.store, book.ctx, {
        entryId: "lend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "lend",
        kind: "lending",
        cashAccountId: "cash",
        principalAccountId: "recv",
        amountMinor: 100_000,
      }),
    );
    const result = postRepayment(book.store, book.ctx, {
      entryId: "repay-too-much",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "repay",
      cashAccountId: "cash",
      principalAccountId: "recv",
      originalEntryId: "lend-1",
      linkId: "link-too-much",
      amountMinor: 100_001,
    });
    expect(code(result)).toBe("open_amount_exceeded");
    expect(native(book, "recv")).toBe(100_000);
    expect(book.store.inspect().settlements).toHaveLength(0);
  });
});
