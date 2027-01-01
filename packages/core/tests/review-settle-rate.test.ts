import { describe, expect, it } from "vitest";
import {
  ok,
  postPersonalAdvance,
  reconcileBalance,
  settleLinks,
  verifyInvoiceTotals,
  voidEntry,
  postStandard,
} from "../src/index";
import { DAY, PERIOD, account, actor, capture, code, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

function pairBooks() {
  const personal = workspace("ws-p", "personal", "CNY");
  const company = workspace("ws-c", "company", "CNY");
  const store = new MemoryLedgerStore();
  store.seed({
    workspaces: [personal, company],
    accounts: [
      account({ id: "p-cash", workspaceId: personal.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 20_000 }),
      account({ id: "p-recv", workspaceId: personal.id, groupKind: "receivable", currency: "CNY" }),
      account({ id: "c-cash", workspaceId: company.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 50_000 }),
      account({ id: "c-pay", workspaceId: company.id, groupKind: "liability", currency: "CNY" }),
      account({ id: "c-spend", workspaceId: company.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
    ],
  });
  return { store, ...capture(actor("owner", [personal.id, company.id])) };
}

function advance(store: MemoryLedgerStore, ctx: ReturnType<typeof capture>["ctx"], amount: number, n: number) {
  return postPersonalAdvance(store, ctx, {
    txDate: DAY,
    accrualPeriod: PERIOD,
    description: "advance",
    amountMinor: amount,
    personal: { entryId: `p-${n}`, workspaceId: "ws-p", cashAccountId: "p-cash", receivableAccountId: "p-recv" },
    company: { entryId: `c-${n}`, workspaceId: "ws-c", expenseAccountId: "c-spend", payableAccountId: "c-pay" },
  });
}

function settle(personalId: string, companyId: string, amount: number, n: string) {
  return {
    linkId: `link-${n}`,
    amountMinor: amount,
    personalAdvanceEntryId: personalId,
    companyAdvanceEntryId: companyId,
    personalSettleEntryId: `ps-${n}`,
    companySettleEntryId: `cs-${n}`,
    personalCashAccountId: "p-cash",
    personalReceivableAccountId: "p-recv",
    companyCashAccountId: "c-cash",
    companyPayableAccountId: "c-pay",
  };
}

describe("settlement links, reconcile rates, and entry identity", () => {
  it("rejects settleLinks when the company advance is mismatched, voided, or short", () => {
    const mismatched = pairBooks();
    must(advance(mismatched.store, mismatched.ctx, 8_800, 1));
    must(advance(mismatched.store, mismatched.ctx, 1_200, 2));
    const crossed = settleLinks(mismatched.store, mismatched.ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "cross",
      personalWorkspaceId: "ws-p",
      companyWorkspaceId: "ws-c",
      items: [settle("p-1", "c-2", 100, "cross")],
    });
    expect(code(crossed)).toBe("not_found");
    expect(crossed.ok ? "" : crossed.error.message).toContain("互指");
    expect(mismatched.store.inspect().entries.some((entry) => entry.id === "ps-cross")).toBe(false);

    const voided = pairBooks();
    must(advance(voided.store, voided.ctx, 8_800, 1));
    expect(code(voidEntry(voided.store, voided.ctx, { workspaceId: "ws-c", entryId: "c-1", voidEntryId: "void-c" }))).toBe("workspace_forbidden");
    // A legacy one-sided reversal can exist on restore, even though new ones are now forbidden.
    const prior = voided.store.inspect().entries.find(e => e.id === "c-1");
    if (!prior) throw Error("missing fixture");
    must(voided.store.runInTransaction(tx => {
      tx.updateEntry({ ...prior, approvalStatus: "voided" });
      return { ok: true, value: undefined };
    }));
    const afterVoid = settleLinks(voided.store, voided.ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "voided",
      personalWorkspaceId: "ws-p",
      companyWorkspaceId: "ws-c",
      items: [settle("p-1", "c-1", 100, "void")],
    });
    expect(code(afterVoid)).toBe("already_voided");
    expect(voided.store.inspect().entries.some((entry) => entry.id === "ps-void")).toBe(false);

    const short = pairBooks();
    must(advance(short.store, short.ctx, 8_800, 1));
    must(
      short.store.runInTransaction((tx) => {
        tx.insertSettlement({
          id: "pre-c",
          workspaceId: "ws-c",
          fromEntryId: "pre",
          toEntryId: "c-1",
          amountMinor: 5_000,
        });
        return ok(undefined);
      }),
    );
    const companyShort = settleLinks(short.store, short.ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "short",
      personalWorkspaceId: "ws-p",
      companyWorkspaceId: "ws-c",
      items: [settle("p-1", "c-1", 4_000, "short")],
    });
    expect(code(companyShort)).toBe("open_amount_exceeded");
    expect(companyShort.ok ? "" : companyShort.error.message).toContain("公司侧");
    expect(short.store.inspect().entries.some((entry) => entry.id === "ps-short")).toBe(false);
  });

  it("reconciles a foreign balance at the current reference rate or the supplied rate", () => {
    const open = (entryId: string, rate?: number) => {
      const ws = workspace("ws-fx", "personal", "CNY");
      const store = new MemoryLedgerStore();
      store.seed({
        workspaces: [ws],
        accounts: [
          account({
            id: "usd",
            workspaceId: ws.id,
            groupKind: "liquid",
            currency: "USD",
            openingBalanceMinor: 10_000,
            openingRateE6: 7_000_000,
          }),
          account({
            id: "offset",
            workspaceId: ws.id,
            groupKind: "liquid",
            currency: "USD",
            includeInNetWorth: false,
            openingRateE6: 7_000_000,
          }),
        ],
      });
      must(
        reconcileBalance(store, capture(actor("owner", [ws.id])).ctx, {
          entryId,
          workspaceId: ws.id,
          accountId: "usd",
          offsetAccountId: "offset",
          txDate: DAY,
          accrualPeriod: PERIOD,
          description: "reconcile",
          actualBalanceMinor: 12_000,
          ...(rate === undefined ? {} : { exchangeRateE6: rate }),
        }),
      );
      return store.inspect().lines.find((item) => item.entryId === entryId && item.accountId === "usd");
    };
    const reference = open("rec-ref");
    expect(reference?.exchangeRateE6).toBe(7_200_000);
    expect(reference?.baseAmountMinor).toBe(14_400);
    const supplied = open("rec-given", 8_000_000);
    expect(supplied?.exchangeRateE6).toBe(8_000_000);
    expect(supplied?.baseAmountMinor).toBe(16_000);
  });

  it("returns invoice totals without a hardcoded zero tax rate", () => {
    expect(must(verifyInvoiceTotals(10_000, 600, 10_600))).toEqual({ netMinor: 10_000, taxMinor: 600, grossMinor: 10_600 });
    expect(must(verifyInvoiceTotals(10_000, 600, 10_600, 600)).taxRateBps).toBe(600);
    expect(must(verifyInvoiceTotals(100, 0, 100, 0)).taxRateBps).toBe(0);
    expect(code(verifyInvoiceTotals(100, 0, 100, -1))).toBe("rate_not_positive");
  });

  it("rolls back when insertEntry repeats an entry id", () => {
    const book = personalBook();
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
    const original = book.store.inspect().entries.find((entry) => entry.id === "spend-1");
    const firstLine = book.store.inspect().lines.find((item) => item.entryId === "spend-1");
    if (!original || !firstLine) {
      throw new Error("missing seeded entry");
    }
    expect(() => {
      book.store.runInTransaction((tx) => {
        tx.insertEntry({ ...original, id: "extra", description: "side" });
        tx.insertLine({ ...firstLine, id: "extra-line", entryId: "extra" });
        tx.insertEntry({ ...original, description: "overwrite" });
        return ok(undefined);
      });
    }).toThrow("分录 id 重复。");
    const after = book.store.inspect();
    expect(after.entries.some((entry) => entry.id === "extra")).toBe(false);
    expect(after.lines.some((item) => item.id === "extra-line")).toBe(false);
    expect(after.entries.find((entry) => entry.id === "spend-1")?.description).toBe("meal");
  });
});
