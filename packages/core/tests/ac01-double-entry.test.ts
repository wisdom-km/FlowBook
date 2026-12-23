import { describe, expect, it } from "vitest";
import { postManualEntry, postStandard, type DraftEntry } from "../src/index";
import { DAY, PERIOD, code, must, personalBook } from "./ledgerFixture";

function manual(baseDebit: number, baseCredit: number): DraftEntry {
  return {
    id: "manual-1",
    workspaceId: "ws-p",
    entryKind: "standard",
    txDate: DAY,
    accrualPeriod: PERIOD,
    description: "manual",
    categoryId: null,
    categoryKind: "expense",
    source: null,
    linkedEntryId: null,
    parentEntryId: null,
    lines: [
      line("d", "cash", "debit", baseDebit),
      line("c", "spend", "credit", baseCredit),
    ],
  };
}

function line(id: string, accountId: string, direction: "debit" | "credit", amount: number): DraftEntry["lines"][number] {
  return {
    id,
    accountId,
    direction,
    amountMinor: amount,
    currency: "CNY",
    exchangeRateE6: 1_000_000,
    baseAmountMinor: amount,
    taxRateBps: null,
    taxAmountMinor: null,
  };
}

describe("double entry", () => {
  it("rejects an unbalanced manual entry (AC-01)", () => {
    const book = personalBook();
    const result = postManualEntry(book.store, book.ctx, manual(424242, 1));
    expect(code(result)).toBe("unbalanced_entry");
    expect(book.store.inspect().entries).toHaveLength(0);
    expect(book.lines.join("\n")).toContain("reason_code=unbalanced_entry");
    expect(book.lines.join("\n")).toContain("req-1");
    expect(book.lines.join("\n")).not.toContain("424242");
  });

  it("posts a balanced entry (AC-01)", () => {
    const book = personalBook();
    const entry = must(postManualEntry(book.store, book.ctx, manual(3_000, 3_000)));
    const lines = book.store.inspect().lines.filter((item) => item.entryId === entry.id);
    const debit = lines.filter((item) => item.direction === "debit").reduce((sum, item) => sum + item.baseAmountMinor, 0);
    const credit = lines.filter((item) => item.direction === "credit").reduce((sum, item) => sum + item.baseAmountMinor, 0);
    expect(debit).toBe(credit);
    expect(book.lines.join("\n")).toContain("entry_kind=standard");
    expect(book.lines.join("\n")).toContain("req-1");
  });

  it("rejects a split whose parts do not sum to the parent (AC-01)", () => {
    const book = personalBook();
    const result = postStandard(book.store, book.ctx, {
      entryId: "split-bad",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "split",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 10_000,
      splits: [
        { lineId: "a", accountId: "spend", amountMinor: 4_000 },
        { lineId: "b", accountId: "spend", amountMinor: 5_000 },
      ],
    });
    expect(code(result)).toBe("split_mismatch");
    expect(book.store.inspect().entries).toHaveLength(0);
  });

  it("accepts a split whose parts sum to the parent (AC-01)", () => {
    const book = personalBook();
    must(
      postStandard(book.store, book.ctx, {
        entryId: "split-ok",
        workspaceId: book.ws.id,
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "split",
        categoryKind: "expense",
        categoryId: null,
        paymentAccountId: "cash",
        categoryAccountId: "spend",
        amountMinor: 10_000,
        splits: [
          { lineId: "a", accountId: "spend", amountMinor: 4_000 },
          { lineId: "b", accountId: "income", amountMinor: 6_000 },
        ],
      }),
    );
    const lines = book.store.inspect().lines;
    const debit = lines.filter((item) => item.direction === "debit").reduce((sum, item) => sum + item.baseAmountMinor, 0);
    const credit = lines.filter((item) => item.direction === "credit").reduce((sum, item) => sum + item.baseAmountMinor, 0);
    expect(debit).toBe(10_000);
    expect(credit).toBe(10_000);
    expect(lines).toHaveLength(3);
  });
});
