import { describe, expect, it } from "vitest";
import {
  postBadDebt,
  postLending,
  postManualEntry,
  postRefund,
  postRepayment,
  postStandard,
  voidEntry,
  type DraftLine,
} from "../src/index";
import { DAY, PERIOD, account, actor, capture, code, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

function line(
  id: string,
  accountId: string,
  direction: DraftLine["direction"],
  amountMinor: number,
  baseAmountMinor: number,
  currency: DraftLine["currency"],
  exchangeRateE6: number,
): DraftLine {
  return {
    id,
    accountId,
    direction,
    amountMinor,
    currency,
    exchangeRateE6,
    baseAmountMinor,
    taxRateBps: null,
    taxAmountMinor: null,
  };
}

describe("voided originals and refund caps", () => {
  it("rejects repayment, bad debt, and refund after the original entry is voided", () => {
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
    must(voidEntry(book.store, book.ctx, { workspaceId: book.ws.id, entryId: "lend-1", voidEntryId: "void-lend" }));
    const repay = postRepayment(book.store, book.ctx, {
      entryId: "repay-1",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "repay",
      cashAccountId: "cash",
      principalAccountId: "recv",
      originalEntryId: "lend-1",
      linkId: "link-repay",
      amountMinor: 1,
    });
    const bad = postBadDebt(book.store, book.ctx, {
      entryId: "bad-1",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "bad",
      receivableAccountId: "recv",
      sinkAccountId: "bad",
      originalEntryId: "lend-1",
      linkId: "link-bad",
      amountMinor: 1,
    });
    expect(code(repay)).toBe("already_voided");
    expect(code(bad)).toBe("already_voided");
    must(
      postStandard(book.store, book.ctx, {
        entryId: "spend-1",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "meal",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 10_000,
      }),
    );
    must(voidEntry(book.store, book.ctx, { workspaceId: book.ws.id, entryId: "spend-1", voidEntryId: "void-spend" }));
    const refund = postRefund(book.store, book.ctx, {
      entryId: "refund-1",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "refund",
      cashAccountId: "cash",
      principalAccountId: "spend",
      originalEntryId: "spend-1",
      amountMinor: 1,
    });
    expect(code(refund)).toBe("already_voided");
    const ids = book.store.inspect().entries.map((entry) => entry.id);
    expect(ids).not.toContain("repay-1");
    expect(ids).not.toContain("bad-1");
    expect(ids).not.toContain("refund-1");
  });

  it("rejects a split or cross-currency refund above the debit base total", () => {
    const book = personalBook(50_000);
    must(
      postManualEntry(book.store, book.ctx, {
        id: "split-1",
        workspaceId: book.ws.id,
        entryKind: "standard",
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "split",
        categoryId: null,
        categoryKind: "expense",
        source: null,
        linkedEntryId: null,
        parentEntryId: null,
        lines: [
          line("split-a", "spend", "debit", 4_000, 4_000, "CNY", 1_000_000),
          line("split-b", "sink", "debit", 6_000, 6_000, "CNY", 1_000_000),
          line("split-c", "cash", "credit", 10_000, 10_000, "CNY", 1_000_000),
        ],
      }),
    );
    must(
      postRefund(book.store, book.ctx, {
        entryId: "refund-part",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "part",
        cashAccountId: "cash",
        principalAccountId: "spend",
        originalEntryId: "split-1",
        amountMinor: 7_000,
      }),
    );
    const over = postRefund(book.store, book.ctx, {
      entryId: "refund-over",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "over",
      cashAccountId: "cash",
      principalAccountId: "spend",
      originalEntryId: "split-1",
      amountMinor: 3_001,
    });
    expect(code(over)).toBe("open_amount_exceeded");
    expect(book.store.inspect().entries.some((entry) => entry.id === "refund-over")).toBe(false);

    const ws = workspace("ws-fx", "personal", "CNY");
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "usd", workspaceId: ws.id, groupKind: "liquid", currency: "USD", openingBalanceMinor: 50_000 }),
        account({ id: "part-a", workspaceId: ws.id, groupKind: "liquid", currency: "USD", includeInNetWorth: false }),
        account({ id: "part-b", workspaceId: ws.id, groupKind: "liquid", currency: "USD", includeInNetWorth: false }),
        account({ id: "offset", workspaceId: ws.id, groupKind: "liquid", currency: "USD", includeInNetWorth: false }),
      ],
    });
    const fx = capture(actor("owner", [ws.id]));
    must(
      postManualEntry(store, fx.ctx, {
        id: "fx-spend",
        workspaceId: ws.id,
        entryKind: "standard",
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "fx",
        categoryId: null,
        categoryKind: "expense",
        source: null,
        linkedEntryId: null,
        parentEntryId: null,
        lines: [
          line("fx-a", "part-a", "debit", 1_000, 7_200, "USD", 7_200_000),
          line("fx-b", "part-b", "debit", 9_000, 64_800, "USD", 7_200_000),
          line("fx-c", "usd", "credit", 10_000, 72_000, "USD", 7_200_000),
        ],
      }),
    );
    must(
      postRefund(store, fx.ctx, {
        entryId: "refund-usd",
        workspaceId: ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "usd",
        cashAccountId: "usd",
        principalAccountId: "offset",
        originalEntryId: "fx-spend",
        amountMinor: 2_000,
      }),
    );
    const usdLine = store.inspect().lines.find((item) => item.entryId === "refund-usd" && item.direction === "debit");
    expect(usdLine?.amountMinor).toBe(2_000);
    expect(usdLine?.baseAmountMinor).toBe(14_400);
    const fxOver = postRefund(store, fx.ctx, {
      entryId: "refund-usd-over",
      workspaceId: ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "usd-over",
      cashAccountId: "usd",
      principalAccountId: "offset",
      originalEntryId: "fx-spend",
      amountMinor: 8_001,
    });
    expect(code(fxOver)).toBe("open_amount_exceeded");
    expect(store.inspect().entries.some((entry) => entry.id === "refund-usd-over")).toBe(false);
  });
});
