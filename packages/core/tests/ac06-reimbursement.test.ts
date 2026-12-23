import { describe, expect, it } from "vitest";
import {
  calculateAssets,
  calculateHistoricalActivity,
  postPersonalAdvance,
  postShareholderLoan,
  settleLinks,
  type ActorContext,
  type JournalEntry,
} from "../src/index";
import { MemoryLedgerStore } from "./memoryLedgerStore";
import { DAY, NOW, PERIOD, account, actor, capture, code, must, workspace } from "./ledgerFixture";

function linkedBooks(archiveCompanyCash = false) {
  const personal = workspace("ws-p", "personal", "CNY");
  const company = workspace("ws-c", "company", "CNY");
  const who = actor("owner", [personal.id, company.id]);
  const store = new MemoryLedgerStore();
  store.seed({
    workspaces: [personal, company],
    accounts: [
      account({ id: "p-cash", workspaceId: personal.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 20_000 }),
      account({ id: "p-recv", workspaceId: personal.id, groupKind: "receivable", currency: "CNY" }),
      account({
        id: "c-cash",
        workspaceId: company.id,
        groupKind: "liquid",
        currency: "CNY",
        openingBalanceMinor: 50_000,
        archivedAt: archiveCompanyCash ? NOW : null,
      }),
      account({ id: "c-pay", workspaceId: company.id, groupKind: "liability", currency: "CNY" }),
      account({ id: "c-spend", workspaceId: company.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
    ],
  });
  return { store, personal, company, ...capture(who) };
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

describe("reimbursement links", () => {
  it("links a personal advance to a company expense (AC-06)", () => {
    const book = linkedBooks();
    const posted = must(advance(book.store, book.ctx, 8_800, 1));
    expect(posted.personal.linkedEntryId).toBe(posted.company.id);
    expect(posted.company.linkedEntryId).toBe(posted.personal.id);
    expect(must(calculateHistoricalActivity(book.store, book.ctx.actor, "ws-p", PERIOD)).expenseMinor).toBe(0);
    expect(must(calculateHistoricalActivity(book.store, book.ctx.actor, "ws-c", PERIOD)).expenseMinor).toBe(8_800);
  });

  it("settles several advances in one transaction (AC-06)", () => {
    const book = linkedBooks();
    must(advance(book.store, book.ctx, 8_800, 1));
    must(advance(book.store, book.ctx, 1_200, 2));
    const settled = must(
      settleLinks(book.store, book.ctx, {
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "settle",
        personalWorkspaceId: "ws-p",
        companyWorkspaceId: "ws-c",
        items: [8_800, 1_200].map((amount, index) => ({
          linkId: `link-${index + 1}`,
          amountMinor: amount,
          personalAdvanceEntryId: `p-${index + 1}`,
          companyAdvanceEntryId: `c-${index + 1}`,
          personalSettleEntryId: `ps-${index + 1}`,
          companySettleEntryId: `cs-${index + 1}`,
          personalCashAccountId: "p-cash",
          personalReceivableAccountId: "p-recv",
          companyCashAccountId: "c-cash",
          companyPayableAccountId: "c-pay",
        })),
      }),
    );
    expect(settled.count).toBe(2);
    expect(native(book.store, book.ctx.actor, "ws-p", "p-cash")).toBe(20_000);
    expect(native(book.store, book.ctx.actor, "ws-p", "p-recv")).toBe(0);
    expect(native(book.store, book.ctx.actor, "ws-c", "c-cash")).toBe(40_000);
    expect(native(book.store, book.ctx.actor, "ws-c", "c-pay")).toBe(0);
    expect(must(calculateHistoricalActivity(book.store, book.ctx.actor, "ws-c", PERIOD)).expenseMinor).toBe(10_000);
    expect(book.lines.join("\n")).toContain("settlement_done");
  });

  it("posts a shareholder loan without treating it as income or expense (AC-06)", () => {
    const book = linkedBooks();
    const posted = must(
      postShareholderLoan(book.store, book.ctx, {
        txDate: DAY,
        accrualPeriod: PERIOD,
        description: "loan",
        amountMinor: 5_000,
        personal: { entryId: "p-loan", workspaceId: "ws-p", cashAccountId: "p-cash", receivableAccountId: "p-recv" },
        company: { entryId: "c-loan", workspaceId: "ws-c", cashAccountId: "c-cash", liabilityAccountId: "c-pay" },
      }),
    );
    expect(posted.personal.linkedEntryId).toBe("c-loan");
    expect(posted.company.linkedEntryId).toBe("p-loan");
    expect(posted.personal.categoryKind).toBeNull();
    expect(posted.company.categoryKind).toBeNull();
    const personal = must(calculateHistoricalActivity(book.store, book.ctx.actor, "ws-p", PERIOD));
    const company = must(calculateHistoricalActivity(book.store, book.ctx.actor, "ws-c", PERIOD));
    expect(personal.expenseMinor).toBe(0);
    expect(personal.incomeMinor).toBe(0);
    expect(company.expenseMinor).toBe(0);
    expect(company.incomeMinor).toBe(0);
  });

  it("rolls back both settlement entries when the company cash account is archived (AC-06)", () => {
    const book = linkedBooks(true);
    must(advance(book.store, book.ctx, 8_800, 1));
    const before = book.store.inspect().entries.length;
    const result = settleLinks(book.store, book.ctx, {
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "settle",
      personalWorkspaceId: "ws-p",
      companyWorkspaceId: "ws-c",
      items: [
        {
          linkId: "link-x",
          amountMinor: 8_800,
          personalAdvanceEntryId: "p-1",
          companyAdvanceEntryId: "c-1",
          personalSettleEntryId: "ps-x",
          companySettleEntryId: "cs-x",
          personalCashAccountId: "p-cash",
          personalReceivableAccountId: "p-recv",
          companyCashAccountId: "c-cash",
          companyPayableAccountId: "c-pay",
        },
      ],
    });
    expect(code(result)).toBe("archived_account");
    expect(book.store.inspect().entries).toHaveLength(before);
    expect(book.store.inspect().settlements).toHaveLength(0);
    expect(native(book.store, book.ctx.actor, "ws-p", "p-recv")).toBe(8_800);
  });

  it("restores the store when a transaction throws (AC-06)", () => {
    const book = linkedBooks();
    const ghost: JournalEntry = {
      id: "ghost",
      workspaceId: "ws-p",
      entryKind: "standard",
      approvalStatus: "posted",
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "ghost",
      categoryId: null,
      categoryKind: null,
      source: null,
      importFingerprint: null,
      linkedEntryId: null,
      parentEntryId: null,
      lockedAt: null,
      createdBy: "user-1",
      approvedBy: null,
    };
    expect(() => {
      book.store.runInTransaction((tx) => {
        tx.insertEntry(ghost);
        throw new Error("boom");
      });
    }).toThrow("boom");
    expect(book.store.inspect().entries).toHaveLength(0);
  });
});

function native(store: MemoryLedgerStore, who: ActorContext, workspaceId: string, accountId: string): number {
  const row = must(calculateAssets(store, who, workspaceId)).accounts.find((item) => item.accountId === accountId);
  if (!row) {
    throw new Error(accountId);
  }
  return row.nativeMinor;
}
