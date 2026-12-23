import { describe, expect, it } from "vitest";
import {
  calculateAssets,
  calculateHistoricalActivity,
  correctOpeningBalance,
  postStandard,
  reconcileBalance,
  updateValuationBalance,
} from "../src/index";
import { DAY, PERIOD, account, actor, capture, code, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

describe("balance reconcile", () => {
  it("sets the book balance to the stated balance without adding expense (AC-10)", () => {
    const book = personalBook(50_000);
    must(
      postStandard(book.store, book.ctx, {
        entryId: "spend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "spend",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 3_000,
      }),
    );
    must(
      reconcileBalance(book.store, book.ctx, {
        entryId: "rec-1",
        workspaceId: book.ws.id,
        accountId: "cash",
        offsetAccountId: "sink",
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "reconcile",
        actualBalanceMinor: 46_000,
      }),
    );
    const assets = must(calculateAssets(book.store, book.ctx.actor, book.ws.id));
    const activity = must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD));
    expect(assets.accounts.find((row) => row.accountId === "cash")?.nativeMinor).toBe(46_000);
    expect(activity.expenseMinor).toBe(3_000);
    expect(activity.netExpenseMinor).toBe(3_000);
    expect(book.store.inspect().entries.find((entry) => entry.id === "rec-1")?.entryKind).toBe("reconcile");
    expect(book.lines.join("\n")).toContain("reconcile_done");
  });

  it("corrects an opening balance without a consumption entry (AC-10)", () => {
    const book = personalBook(50_000);
    must(correctOpeningBalance(book.store, book.ctx, { accountId: "cash", openingBalanceMinor: 48_000 }));
    const assets = must(calculateAssets(book.store, book.ctx.actor, book.ws.id));
    const activity = must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD));
    expect(assets.accounts.find((row) => row.accountId === "cash")?.nativeMinor).toBe(48_000);
    expect(activity.expenseMinor).toBe(0);
    expect(book.store.inspect().entries).toHaveLength(0);
  });

  it("updates a valuation account balance directly (AC-10)", () => {
    const ws = workspace("ws-p", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "fund", workspaceId: ws.id, groupKind: "valuation", currency: "CNY", openingBalanceMinor: 1_000 }),
        account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 1_000 }),
      ],
    });
    const { ctx } = capture(who);
    must(updateValuationBalance(store, ctx, { accountId: "fund", balanceMinor: 2_500 }));
    expect(must(calculateAssets(store, who, ws.id)).accounts.find((row) => row.accountId === "fund")?.nativeMinor).toBe(2_500);
    expect(must(calculateHistoricalActivity(store, who, ws.id, PERIOD)).expenseMinor).toBe(0);
    expect(code(updateValuationBalance(store, ctx, { accountId: "cash", balanceMinor: 2_500 }))).toBe("group_kind_rejected");
  });
});
