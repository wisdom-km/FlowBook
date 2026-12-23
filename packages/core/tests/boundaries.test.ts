import { describe, expect, it } from "vitest";
import {
  calculateAssets,
  calculateHistoricalActivity,
  lockAccrualPeriod,
  postStandard,
  voidEntry,
} from "../src/index";
import { DAY, NOW, PERIOD, account, actor, capture, code, must, personalBook, workspace } from "./ledgerFixture";
import { MemoryLedgerStore } from "./memoryLedgerStore";

describe("ledger boundaries", () => {
  it("voids by reversal and keeps the original entry", () => {
    const book = personalBook(20_000);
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
    must(voidEntry(book.store, book.ctx, { workspaceId: book.ws.id, entryId: "spend-1", voidEntryId: "void-1" }));
    const entries = book.store.inspect().entries;
    expect(entries).toHaveLength(2);
    expect(entries.find((entry) => entry.id === "spend-1")?.approvalStatus).toBe("voided");
    expect(entries.find((entry) => entry.id === "void-1")?.entryKind).toBe("void");
    expect(must(calculateAssets(book.store, book.ctx.actor, book.ws.id)).accounts.find((row) => row.accountId === "cash")?.nativeMinor).toBe(20_000);
    expect(must(calculateHistoricalActivity(book.store, book.ctx.actor, book.ws.id, PERIOD)).expenseMinor).toBe(0);
    expect(book.lines.join("\n")).toContain("entry_voided");
    expect(code(voidEntry(book.store, book.ctx, { workspaceId: book.ws.id, entryId: "spend-1", voidEntryId: "void-2" }))).toBe("already_voided");
    expect(book.store.inspect().entries).toHaveLength(2);
  });

  it("rejects a write to an archived account", () => {
    const ws = workspace("ws-p", "personal", "CNY");
    const who = actor("owner", [ws.id]);
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [ws],
      accounts: [
        account({ id: "cash", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", archivedAt: NOW, openingBalanceMinor: 1_000 }),
        account({ id: "spend", workspaceId: ws.id, groupKind: "liquid", currency: "CNY", includeInNetWorth: false }),
      ],
    });
    const { ctx } = capture(who);
    const result = postStandard(store, ctx, {
      entryId: "nope",
      workspaceId: ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "archived",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 100,
    });
    expect(code(result)).toBe("archived_account");
    expect(store.inspect().entries).toHaveLength(0);
  });

  it("rejects posts and voids in a locked period", () => {
    const book = personalBook();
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
        amountMinor: 100,
      }),
    );
    must(lockAccrualPeriod(book.store, book.ctx, book.ws.id, PERIOD));
    expect(book.store.inspect().entries.find((entry) => entry.id === "spend-1")?.lockedAt).toBe(NOW);
    const posted = postStandard(book.store, book.ctx, {
      entryId: "spend-2",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "later",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 100,
    });
    expect(code(posted)).toBe("period_locked");
    expect(code(voidEntry(book.store, book.ctx, { workspaceId: book.ws.id, entryId: "spend-1", voidEntryId: "void-1" }))).toBe("period_locked");
    expect(book.store.inspect().entries).toHaveLength(1);
    expect(book.lines.join("\n")).toContain("period_locked");
  });

  it("refuses an accountant read of a personal workspace", () => {
    const personal = workspace("ws-p", "personal", "CNY");
    const company = workspace("ws-c", "company", "CNY");
    const store = new MemoryLedgerStore();
    store.seed({
      workspaces: [personal, company],
      accounts: [account({ id: "p-cash", workspaceId: personal.id, groupKind: "liquid", currency: "CNY", openingBalanceMinor: 10 })],
    });
    const accountant = actor("accountant", [personal.id, company.id]);
    const owner = actor("owner", [personal.id]);
    expect(code(store.listAccounts(accountant, personal.id))).toBe("accountant_personal_forbidden");
    expect(code(store.getAccount(accountant, "p-cash"))).toBe("accountant_personal_forbidden");
    expect(code(store.listAccounts(accountant, company.id))).toBe("ok");
    expect(code(store.listAccounts(owner, personal.id))).toBe("ok");
    expect(code(store.listAccounts(actor("owner", ["other"]), personal.id))).toBe("workspace_forbidden");
  });

  it("rejects a blank request id without logging", () => {
    const book = personalBook();
    const quiet = capture(book.ctx.actor, "  ");
    const result = postStandard(book.store, quiet.ctx, {
      entryId: "no-id",
      workspaceId: book.ws.id,
      txDate: DAY,
      accrualPeriod: PERIOD,
      description: "missing",
      categoryKind: "expense",
      categoryId: null,
      paymentAccountId: "cash",
      categoryAccountId: "spend",
      amountMinor: 100,
    });
    expect(code(result)).toBe("missing_request_id");
    expect(quiet.lines).toHaveLength(0);
    expect(book.store.inspect().entries).toHaveLength(0);
  });
});


